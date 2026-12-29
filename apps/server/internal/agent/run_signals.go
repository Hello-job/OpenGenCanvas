package agent

import (
	"context"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"opengencanvas.local/server/internal/database"
)

const externalRunChannel = "opengencanvas_external_run_events"

// RunSignals multiplexes external run wakeups over one PostgreSQL connection.
// The event log is authoritative. A wakeup can cover any number of commits.
type RunSignals struct {
	config *pgx.ConnConfig
	mu     sync.Mutex
	byRun  map[string]map[chan struct{}]struct{}
	stop   context.CancelFunc
}

func NewRunSignals(db *database.DB) *RunSignals {
	return &RunSignals{config: db.Listener.Config().ConnConfig, byRun: make(map[string]map[chan struct{}]struct{})}
}

func (s *RunSignals) Subscribe(runID string) (<-chan struct{}, func()) {
	s.mu.Lock()
	defer s.mu.Unlock()
	updates := make(chan struct{}, 1)
	if s.byRun[runID] == nil {
		s.byRun[runID] = make(map[chan struct{}]struct{})
	}
	s.byRun[runID][updates] = struct{}{}
	if s.stop == nil {
		ctx, stop := context.WithCancel(context.Background())
		s.stop = stop
		go s.listen(ctx)
	}
	return updates, func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		delete(s.byRun[runID], updates)
		if len(s.byRun[runID]) == 0 {
			delete(s.byRun, runID)
		}
		if len(s.byRun) == 0 && s.stop != nil {
			s.stop()
			s.stop = nil
		}
	}
}

func (s *RunSignals) listen(ctx context.Context) {
	for ctx.Err() == nil {
		s.listenOnce(ctx)
		select {
		case <-ctx.Done():
			return
		case <-time.After(500 * time.Millisecond):
		}
	}
}

func (s *RunSignals) listenOnce(ctx context.Context) {
	conn, e := pgx.ConnectConfig(ctx, s.config)
	if e != nil {
		return
	}
	defer func() {
		closeCtx, cancel := context.WithTimeout(context.Background(), time.Second)
		defer cancel()
		conn.Close(closeCtx)
	}()
	if _, e := conn.Exec(ctx, "LISTEN "+externalRunChannel); e != nil {
		return
	}
	// Read through the durable log after LISTEN commits, including commits made
	// while the listener was disconnected or starting up.
	s.wake("")
	for {
		notice, e := conn.WaitForNotification(ctx)
		if e != nil {
			return
		}
		s.wake(notice.Payload)
	}
}

func (s *RunSignals) wake(runID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if runID != "" {
		wakeSubscribers(s.byRun[runID])
		return
	}
	for _, subscribers := range s.byRun {
		wakeSubscribers(subscribers)
	}
}

func wakeSubscribers(subscribers map[chan struct{}]struct{}) {
	for subscriber := range subscribers {
		select {
		case subscriber <- struct{}{}:
		default:
		}
	}
}
