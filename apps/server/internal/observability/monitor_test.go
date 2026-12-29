package observability

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/rivertype"
	"go.opentelemetry.io/otel/trace"
)

func TestHTTPToRiverTraceAndExport(t *testing.T) {
	var mu sync.Mutex
	data := make(map[string][]byte)
	receiver := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, err := io.ReadAll(r.Body)
		if err != nil {
			t.Error(err)
		}
		mu.Lock()
		data[r.URL.Path] = append(data[r.URL.Path], b...)
		mu.Unlock()
		w.Header().Set("Content-Type", "application/x-protobuf")
		w.WriteHeader(http.StatusOK)
	}))
	defer receiver.Close()
	var logs bytes.Buffer
	m, err := New(t.Context(), "api", nil, slog.New(slog.NewJSONHandler(&logs, nil)), receiver.URL)
	if err != nil {
		t.Fatal(err)
	}
	engine := gin.New()
	engine.Use(m.HTTP)
	p := &rivertype.JobInsertParams{Metadata: []byte(`{"existing":42}`)}
	engine.GET("/runs/:id", func(c *gin.Context) {
		_, err := m.InsertMany(c.Request.Context(), []*rivertype.JobInsertParams{p},
			func(context.Context) ([]*rivertype.JobInsertResult, error) { return nil, nil })
		if err != nil {
			t.Error(err)
		}
		c.Status(202)
	})
	res := httptest.NewRecorder()
	engine.ServeHTTP(res, httptest.NewRequest("GET", "/runs/private-value?user=private-value", nil))
	tid := res.Header().Get("X-Trace-ID")
	var meta map[string]json.RawMessage
	if len(tid) != 32 || json.Unmarshal(p.Metadata, &meta) != nil || string(meta["existing"]) != "42" {
		t.Fatal("missing trace or lost job metadata")
	}
	job := &rivertype.JobRow{Queue: "agents", Metadata: p.Metadata, EncodedArgs: []byte("private-value")}
	err = m.Work(t.Context(), job, func(ctx context.Context) error {
		if trace.SpanContextFromContext(ctx).TraceID().String() != tid {
			t.Error("trace lost during enqueue")
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	_ = m.Work(t.Context(), job, func(context.Context) error { return river.JobSnooze(time.Second) })
	m.Close()
	scrape := httptest.NewRecorder()
	m.Handler(nil).ServeHTTP(scrape, httptest.NewRequest("GET", "/metrics", nil))
	text := scrape.Body.String()
	if !strings.Contains(text, `route="/runs/:id"`) || !strings.Contains(text, `outcome="snoozed"`) ||
		!strings.Contains(text, `ogc_active_jobs{queue="agents"} 0`) || !strings.Contains(logs.String(), tid) {
		t.Error("unexpected HTTP or worker instrumentation")
	}
	mu.Lock()
	defer mu.Unlock()
	for path, key := range map[string]string{"/v1/traces": "river.work agents", "/v1/logs": "river work"} {
		if !bytes.Contains(data[path], []byte(key)) {
			t.Errorf("missing OTLP %s", path)
		}
		if strings.Contains(text+logs.String()+string(data[path]), "private-value") {
			t.Fatal("raw user data exported")
		}
	}
}

func TestBrowserErrorSchema(t *testing.T) {
	m, err := New(t.Context(), "serve", nil, slog.Default(), "")
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	r := gin.New()
	r.POST("/", m.BrowserError)
	for body, expected := range map[string]int{
		`{"app":"web","kind":"error"}`:                            204,
		`{"app":"admin","kind":"unhandledrejection"}`:             204,
		`{"app":"web","kind":"error","stack":"private"}`:          400,
		`{"app":"web","kind":"error"}{}`:                          400,
		`{"app":"attacker","kind":"error"}`:                       400,
		`{"app":"web","kind":"other"}`:                            400,
		strings.Repeat(" ", 130) + `{"app":"web","kind":"error"}`: 400,
	} {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest("POST", "/", strings.NewReader(body)))
		if w.Code != expected {
			t.Errorf("unexpected report status %d", w.Code)
		}
	}
}
