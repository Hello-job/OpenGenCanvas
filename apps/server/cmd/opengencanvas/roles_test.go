package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"

	"github.com/riverqueue/river"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/platform"
)

func TestRoleLimits(t *testing.T) {
	p := platform.TaskPolicy{ImageWorkers: 100, AgentWorkers: 100}
	for name, expected := range map[role]int{"serve": 4, "worker-media": 10, "worker-agent": 10} {
		queues := name.queues(p, 12, slog.Default())
		total := 0
		for _, cfg := range queues {
			total += cfg.MaxWorkers
		}
		if total != 11 {
			t.Errorf("%s: assigned %d slots across all queues", name, total)
		}
		for _, q := range []string{"images", "agents"} {
			n := queues[q].MaxWorkers
			if q == "images" && name.media() || q == "agents" && name.agent() {
				if n != expected {
					t.Errorf("%s: %s limit %d", name, q, n)
				}
			} else if n != 0 {
				t.Errorf("%s: unexpected %s consumer", name, q)
			}
		}
	}
	if role("api").queues(p, 12, slog.Default()) != nil || role("typo").valid() {
		t.Fatal("invalid role routing")
	}
}

func testAddress(t *testing.T) string {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	return l.Addr().String()
}

type roleTest struct {
	binary, http string
	env          []string
}

func (r roleTest) run(t *testing.T, name string) {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	defer cancel()
	cmd := exec.CommandContext(ctx, r.binary, name)
	cmd.Env = r.env
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("%s: %s: %v", name, out, err)
	}
}

func eventually(t *testing.T, check func() bool) {
	t.Helper()
	deadline := time.Now().Add(15 * time.Second)
	for time.Now().Before(deadline) {
		if check() {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatal("timed out waiting for process or queue")
}

func probe(addr, path string, status int) string {
	client := http.Client{Timeout: 3 * time.Second}
	res, err := client.Get("http://" + addr + path)
	if err != nil {
		return ""
	}
	defer res.Body.Close()
	body, err := io.ReadAll(res.Body)
	if err != nil || res.StatusCode != status {
		return ""
	}
	return res.Header.Get("X-Trace-ID") + "\n" + string(body)
}

func (r roleTest) start(t *testing.T, name string) (string, func()) {
	t.Helper()
	addr := testAddress(t)
	cmd := exec.Command(r.binary, name)
	cmd.Env = append(r.env, "METRICS_ADDR="+addr)
	var output bytes.Buffer
	cmd.Stdout, cmd.Stderr = &output, &output
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()
	stop := sync.OnceFunc(func() {
		_ = cmd.Process.Signal(syscall.SIGTERM)
		select {
		case err := <-done:
			if err != nil || t.Failed() {
				t.Errorf("%s: %v: %s", name, err, output.String())
			}
		case <-time.After(30 * time.Second):
			_ = cmd.Process.Kill()
			<-done
			t.Errorf("%s failed graceful shutdown", name)
		}
	})
	t.Cleanup(stop)
	eventually(t, func() bool { return probe(addr, "/readyz", 200) != "" })
	return addr, stop
}

func TestRuntimeRoles(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires disposable PostgreSQL")
	}
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_ci_") {
		t.Skip("requires dedicated infrastructure database")
	}
	r := roleTest{binary: t.TempDir() + "/opengencanvas", http: testAddress(t)}
	r.env = []string{"PATH=" + os.Getenv("PATH"), "GIN_MODE=release", "DATABASE_URL=" + dsn,
		"MODEL_ENCRYPTION_KEY=" + base64.StdEncoding.EncodeToString(make([]byte, 32)),
		"LOCAL_STORAGE_PATH=" + t.TempDir(), "AGENT_RUNTIME_PATH=../../../agent-runtime/dist/index.js",
		"HTTP_ADDR=" + r.http, "PUBLIC_URL=http://127.0.0.1:3030", "ADMIN_PUBLIC_URL=http://127.0.0.1:3031"}
	if out, err := exec.CommandContext(t.Context(), "go", "build", "-o", r.binary, ".").CombinedOutput(); err != nil {
		t.Fatalf("build: %s: %v", out, err)
	}
	r.run(t, "migrate")
	api, stopAPI := r.start(t, "api")
	status := strings.Split(probe(r.http, "/api/v1/system/status", 200), "\n")
	if len(status[0]) != 32 || probe(r.http, "/metrics", 404) == "" ||
		!strings.Contains(probe(api, "/metrics", 200), "ogc_http_request_duration_seconds_count") {
		t.Fatal("missing HTTP trace or incorrect metrics exposure")
	}
	r.testQueues(t, dsn)
	stopAPI()
	_, stopAll := r.start(t, "serve")
	r.run(t, "smoke")
	stopAll()
}

func (r roleTest) testQueues(t *testing.T, dsn string) {
	ctx := t.Context()
	db, err := database.Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	client, err := jobs.NewClient(db, slog.Default(), nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	queues := []string{"images", "image-reconcile", "agents", "agent-titles", "default"}
	for _, q := range queues {
		if err := db.ORM.Create(&jobs.DiagnosticRun{ID: q}).Error; err != nil {
			t.Fatal(err)
		}
		if _, err := client.Insert(ctx, jobs.DiagnosticArgs{RunID: q}, &river.InsertOpts{Queue: q}); err != nil {
			t.Fatal(err)
		}
	}
	check := func(n int) bool {
		for i, q := range queues {
			var row jobs.DiagnosticRun
			if err := db.ORM.First(&row, "id = ?", q).Error; err != nil {
				t.Fatal(err)
			}
			if (row.CompletedAt != nil) != (i < n) {
				return false
			}
		}
		return true
	}
	time.Sleep(500 * time.Millisecond)
	if !check(0) {
		t.Fatal("API consumed jobs")
	}
	_, stopMedia := r.start(t, "worker-media")
	eventually(t, func() bool { return check(2) })
	_, stopAgent := r.start(t, "worker-agent")
	eventually(t, func() bool { return check(4) })
	system, stopSystem := r.start(t, "worker-system")
	eventually(t, func() bool { return check(5) })
	r.run(t, "smoke")
	var traced int64
	err = db.ORM.Table("river_job").Where("metadata->>'ogc_traceparent' LIKE '00-%' AND queue = 'default'").
		Count(&traced).Error
	if err != nil || traced != 1 {
		t.Fatalf("smoke job is missing its traceparent: %d %v", traced, err)
	}
	leader := func(addr string) bool {
		body := probe(addr, "/metrics", 200)
		return strings.Contains(body, "ogc_maintenance_leader 1") &&
			strings.Contains(body, "ogc_backlog_sample_success 1")
	}
	eventually(t, func() bool { return leader(system) })
	standby, stopStandby := r.start(t, "worker-system")
	if leader(standby) {
		t.Fatal("duplicate maintenance leader")
	}
	stopSystem()
	eventually(t, func() bool { return leader(standby) })
	stopStandby()
	stopAgent()
	stopMedia()
}
