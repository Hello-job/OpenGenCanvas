package main

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/riverqueue/river"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/config"
	"opengencanvas.local/server/internal/observability"
	"opengencanvas.local/server/internal/platform"
)

type role string

func (r role) http() bool   { return r == "serve" || r == "api" }
func (r role) agent() bool  { return r == "serve" || r == "worker-agent" }
func (r role) media() bool  { return r == "serve" || r == "worker-media" }
func (r role) system() bool { return r == "serve" || r == "worker-system" }
func (r role) valid() bool  { return r.http() || r.agent() || r.media() || r.system() }

func (r role) queues(p platform.TaskPolicy, maxOpen int, log *slog.Logger) map[string]river.QueueConfig {
	if !r.valid() || r == "api" {
		return nil
	}
	// Every enabled queue needs one consumer. Share the remaining slots
	// between media and Agent work first, then auxiliary queues. Keep one
	// slot for other DB users when possible. SQL enforces the hard limit.
	var primary, secondary []queueLimit
	if r.media() {
		primary = append(primary, queueLimit{"images", p.ImageWorkers})
		secondary = append(secondary, queueLimit{"image-reconcile", 2})
	}
	if r.agent() {
		primary = append(primary, queueLimit{"agents", p.AgentWorkers})
		secondary = append(secondary, queueLimit{agent.SessionTitleQueue, 2})
	}
	if r.system() {
		secondary = append(secondary, queueLimit{river.QueueDefault, 1})
	}
	queues := make(map[string]river.QueueConfig)
	slots := maxOpen - 1 - len(primary) - len(secondary)
	if slots < 0 {
		log.Warn("minimum queue consumers share a small pool", "max_open", maxOpen)
	}
	slots = distributeSlots(queues, primary, slots, log)
	distributeSlots(queues, secondary, slots, log)
	return queues
}

type queueLimit struct {
	queue     string
	requested int
}

func distributeSlots(queues map[string]river.QueueConfig, group []queueLimit, slots int, log *slog.Logger) int {
	for _, q := range group {
		queues[q.queue] = river.QueueConfig{MaxWorkers: 1}
	}
	for slots > 0 {
		before := slots
		for _, q := range group {
			cfg := queues[q.queue]
			if cfg.MaxWorkers < q.requested && slots > 0 {
				cfg.MaxWorkers++
				queues[q.queue] = cfg
				slots--
			}
		}
		if before == slots {
			break
		}
	}
	for _, q := range group {
		if n := queues[q.queue].MaxWorkers; n != q.requested {
			log.Warn("queue concurrency capped", "queue", q.queue, "requested", q.requested, "workers", n)
		}
	}
	return slots
}

func (r role) serve(ctx context.Context, cfg config.Config, router *gin.Engine, worker *river.Client[*sql.Tx],
	agents *agent.Service, logger *slog.Logger, monitor *observability.Monitor) error {
	// Stop fetching before canceling work in flight on SIGTERM.
	workerCtx, cancelWorker := context.WithCancel(context.WithoutCancel(ctx))
	defer cancelWorker()
	var stopped <-chan struct{}
	if r != "api" {
		if err := worker.Start(workerCtx); err != nil {
			return err
		}
		stopped = worker.Stopped()
	}
	runCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	var background sync.WaitGroup
	if r.system() {
		background.Go(func() { runMaintenance(runCtx, cfg.DatabaseURL, agents, logger, monitor) })
	}
	failed := make(chan error, 2)
	var servers []*http.Server
	if r.http() {
		servers = append(servers, &http.Server{Addr: cfg.HTTPAddr, Handler: router,
			ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second,
			WriteTimeout: 11 * time.Minute, IdleTimeout: 60 * time.Second})
	}
	if cfg.MetricsAddr != "" {
		servers = append(servers, &http.Server{Addr: cfg.MetricsAddr,
			Handler:           monitor.Handler(agents.DB.SQL.PingContext),
			ReadHeaderTimeout: 3 * time.Second, ReadTimeout: 5 * time.Second,
			WriteTimeout: 8 * time.Second, IdleTimeout: 30 * time.Second})
	}
	for _, server := range servers {
		go func() { failed <- server.ListenAndServe() }()
	}
	logger.Info("process started", "http", r.http(), "river", stopped != nil, "maintenance", r.system())
	var err error
	select {
	case <-ctx.Done():
	case err = <-failed:
	case <-stopped:
		err = errors.New("River stopped unexpectedly")
	}
	cancel()
	shutdown, done := context.WithTimeout(context.Background(), 20*time.Second)
	defer done()
	var group sync.WaitGroup
	for _, server := range servers {
		group.Go(func() {
			if e := server.Shutdown(shutdown); e != nil {
				_ = server.Close()
				logger.Warn("HTTP drain timed out")
			}
		})
	}
	if stopped != nil {
		if e := worker.Stop(shutdown); e != nil {
			cancelWorker()
			force, stop := context.WithTimeout(context.Background(), 5*time.Second)
			defer stop()
			err = errors.Join(err, worker.StopAndCancel(force))
		}
	}
	group.Wait()
	background.Wait()
	return err
}
