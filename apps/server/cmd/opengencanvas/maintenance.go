package main

import (
	"context"
	"log/slog"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/observability"
)

// A dedicated session prevents two system workers (including during a rolling
// upgrade) from running receipt and payment schedules at the same time.
func runMaintenance(ctx context.Context, dsn string, agents *agent.Service, log *slog.Logger,
	monitor *observability.Monitor) {
	for ctx.Err() == nil {
		conn, err := maintenanceSession(ctx, dsn)
		if err != nil && ctx.Err() == nil {
			log.Warn("maintenance election unavailable")
		}
		if conn != nil {
			leadMaintenance(ctx, conn, agents, log, monitor)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(5 * time.Second):
		}
	}
}

func maintenanceSession(ctx context.Context, dsn string) (*pgx.Conn, error) {
	attempt, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	conn, err := pgx.Connect(attempt, dsn)
	if err != nil {
		return nil, err
	}
	var elected bool
	if err = conn.QueryRow(attempt, "SELECT pg_try_advisory_lock(749082352)").Scan(&elected); err != nil || !elected {
		_ = conn.Close(attempt)
		return nil, err
	}
	return conn, nil
}

func leadMaintenance(ctx context.Context, conn *pgx.Conn, agents *agent.Service, log *slog.Logger,
	monitor *observability.Monitor) {
	monitor.Leader(true)
	defer monitor.Leader(false)
	log.Info("maintenance leader acquired")
	run, cancel := context.WithCancel(ctx)
	var wg sync.WaitGroup
	wg.Go(func() { refreshChannelReceipts(run, agents, monitor.MaintenanceFailure) })
	payments := &credits.Service{DB: agents.DB.ORM, Models: agents.Models}
	wg.Go(func() { payments.RunPayments(run, monitor.MaintenanceFailure) })
	defer func() {
		cancel()
		wg.Wait()
		closeCtx, stop := context.WithTimeout(context.Background(), time.Second)
		defer stop()
		_ = conn.Close(closeCtx)
	}()
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			ping, stop := context.WithTimeout(ctx, 3*time.Second)
			err := conn.Ping(ping)
			stop()
			if err != nil {
				log.Warn("maintenance leader lost")
				return
			}
		}
	}
}
