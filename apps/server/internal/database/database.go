package database

import (
	"context"
	"database/sql"
	"embed"
	"fmt"
	"io/fs"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	goosedb "github.com/pressly/goose/v3/database"
	"github.com/riverqueue/river/riverdriver/riverdatabasesql"
	"github.com/riverqueue/river/rivermigrate"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

//go:embed migrations/*.sql
var migrations embed.FS

// DB owns the shared query pool and the separate LISTEN connection pool.
// Stop River before closing either pool.
type DB struct {
	SQL      *sql.DB
	ORM      *gorm.DB
	Listener *pgxpool.Pool
}

func Open(ctx context.Context, databaseURL string) (*DB, error) {
	return OpenWithPool(ctx, databaseURL, DefaultPool())
}

type PoolConfig struct {
	MaxOpen, MaxIdle   int
	IdleTime, Lifetime time.Duration
}

func DefaultPool() PoolConfig {
	return PoolConfig{MaxOpen: 12, MaxIdle: 4, IdleTime: 5 * time.Minute}
}

func (pool PoolConfig) Validate() error {
	// Migration holds an advisory lock on one connection while another performs DDL.
	if pool.MaxOpen < 2 || pool.MaxIdle < 0 || pool.MaxIdle > pool.MaxOpen ||
		pool.Lifetime < 0 || pool.IdleTime < 0 {
		return fmt.Errorf("invalid DB pool limits: require 2 <= DB_MAX_OPEN and 0 <= DB_MAX_IDLE <= DB_MAX_OPEN")
	}
	return nil
}

func OpenWithPool(ctx context.Context, databaseURL string, pool PoolConfig) (*DB, error) {
	if err := pool.Validate(); err != nil {
		return nil, err
	}
	cfg, err := pgxpool.ParseConfig(databaseURL)
	if err != nil {
		return nil, fmt.Errorf("invalid database configuration")
	}
	cfg.ConnConfig.ConnectTimeout = 5 * time.Second
	cfg.MinConns = 0
	cfg.MaxConns = 1 // Only used to acquire River's dedicated LISTEN connection.
	sqlDB := stdlib.OpenDB(*cfg.ConnConfig)
	sqlDB.SetMaxOpenConns(pool.MaxOpen)
	sqlDB.SetMaxIdleConns(pool.MaxIdle)
	sqlDB.SetConnMaxIdleTime(pool.IdleTime)
	sqlDB.SetConnMaxLifetime(pool.Lifetime)
	if err := sqlDB.PingContext(ctx); err != nil {
		_ = sqlDB.Close()
		return nil, fmt.Errorf("database connection failed: check host, credentials and TLS configuration")
	}
	orm, err := gorm.Open(postgres.New(postgres.Config{Conn: sqlDB}), &gorm.Config{
		DisableAutomaticPing: true,                                  // PingContext above respects startup cancellation.
		Logger:               logger.Default.LogMode(logger.Silent), // Do not log bound values or private data.
		NowFunc:              func() time.Time { return time.Now().UTC() },
	})
	if err != nil {
		_ = sqlDB.Close()
		return nil, fmt.Errorf("initialize database ORM failed")
	}
	listener, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		_ = sqlDB.Close()
		return nil, fmt.Errorf("initialize database listener failed")
	}
	return &DB{SQL: sqlDB, ORM: orm, Listener: listener}, nil
}

func (db *DB) Close() error {
	db.Listener.Close()
	return db.SQL.Close()
}

// Transaction exposes two views of ONE transaction. All ORM writes use tx;
// River InsertTx uses sqlTx. The callback must not commit or roll back either view.
// An error or panic rolls back both; a nil error commits both.
func (db *DB) Transaction(ctx context.Context, fn func(tx *gorm.DB, sqlTx *sql.Tx) error) error {
	return db.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		sqlTx, ok := tx.Statement.ConnPool.(*sql.Tx)
		if !ok {
			return fmt.Errorf("GORM transaction does not expose a database/sql transaction")
		}
		return fn(tx, sqlTx)
	})
}

// Migrate is an explicit command. GORM AutoMigrate is deliberately not used.
func Migrate(ctx context.Context, db *DB) error {
	lock, err := db.SQL.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer lock.Rollback()
	if _, err = lock.ExecContext(ctx, "SELECT pg_advisory_xact_lock($1)", int64(749082351)); err != nil {
		return err
	}
	provider, err := migrationProvider(db.SQL)
	if err != nil {
		return err
	}
	if _, err = provider.Up(ctx); err != nil {
		return err
	}
	rm, err := rivermigrate.New(riverdatabasesql.New(db.SQL), nil)
	if err != nil {
		return err
	}
	// Upgrade this target deliberately with the pinned River dependency.
	if _, err = rm.Migrate(ctx, rivermigrate.DirectionUp, &rivermigrate.MigrateOpts{TargetVersion: 8}); err != nil {
		return err
	}
	return lock.Commit()
}

func migrationProvider(db *sql.DB) (*goose.Provider, error) {
	source, err := fs.Sub(migrations, "migrations")
	if err != nil {
		return nil, err
	}
	return goose.NewProvider(goose.DialectPostgres, db, source)
}

func requireAppliedMigrations(ctx context.Context, db *sql.DB) error {
	provider, err := migrationProvider(db)
	if err != nil {
		return err
	}
	// Provider status checks may create the version table. Read its history directly through the store.
	store, err := goosedb.NewStore(goosedb.DialectPostgres, goose.DefaultTablename)
	if err != nil {
		return err
	}
	history, err := store.ListMigrations(ctx, db)
	if err != nil {
		return err
	}
	applied := make(map[int64]bool, len(history))
	for _, entry := range history {
		if _, seen := applied[entry.Version]; !seen {
			applied[entry.Version] = entry.IsApplied
		}
	}
	for _, migration := range provider.ListSources() {
		if !applied[migration.Version] {
			return fmt.Errorf("required Goose migration %05d is not applied", migration.Version)
		}
	}
	return nil
}

func Ready(ctx context.Context, db *DB) error {
	if err := requireAppliedMigrations(ctx, db.SQL); err != nil {
		return err
	}
	if _, err := db.SQL.ExecContext(ctx,
		"SELECT id,enabled,version FROM plugin_settings LIMIT 0; "+
			"SELECT user_id,plugin_id,installed,enabled,tools,version,generation FROM plugin_installations LIMIT 0; "+
			"SELECT plugin_ids FROM agent_sessions LIMIT 0; "+
			"SELECT user_id,grant_generation,version,credentials,application,"+
			"selected_capabilities,selected_user_scopes,"+
			"selected_tenant_scopes FROM feishu_connections LIMIT 0; "+
			"SELECT request_id,session_hash,payload,requested_scopes FROM feishu_setup_requests LIMIT 0; "+
			"SELECT state_hash,session_hash FROM feishu_oauth_requests LIMIT 0; "+
			"SELECT request_id,file_id FROM feishu_document_requests LIMIT 0; "+
			"SELECT source FROM agent_files LIMIT 0; "+
			"SELECT subject,user_id,email FROM google_identities LIMIT 0; "+
			"SELECT token_hash,nonce_hash,intent,user_id,session_hash,expires_at "+
			"FROM google_auth_challenges LIMIT 0"); err != nil {
		return err
	}
	_, err := db.SQL.ExecContext(ctx, "SELECT canvas_id,generation FROM canvas_collaboration_sessions LIMIT 0; SELECT canvas_id,node_id,generation FROM canvas_node_locks LIMIT 0; SELECT canvas_id,version FROM canvas_entity_versions LIMIT 0; SELECT canvas_id,revision FROM canvas_change_events LIMIT 0; SELECT id,method,payload FROM centrifugo_outbox LIMIT 0; SELECT id,state,pricing_status FROM credit_execution_charges LIMIT 0; SELECT charge_id,event_key FROM credit_execution_events LIMIT 0; SELECT billing_protocol FROM image_tasks LIMIT 0; SELECT billing_protocol FROM agent_runs LIMIT 0; SELECT billing_protocol FROM audio_voices LIMIT 0; SELECT scope_id,version FROM credit_scopes LIMIT 0; SELECT id,available,reserved FROM credit_accounts LIMIT 0; SELECT id FROM credit_operations LIMIT 0; SELECT id FROM credit_entries LIMIT 0; SELECT model_id FROM model_price_books LIMIT 0; SELECT id FROM model_price_revisions LIMIT 0; SELECT id FROM credit_quotes LIMIT 0; SELECT id FROM credit_reservations LIMIT 0; SELECT scope_id FROM canvases LIMIT 0; SELECT scope_id FROM image_tasks LIMIT 0; SELECT scope_id FROM image_assets LIMIT 0; SELECT scope_id FROM video_assets LIMIT 0; SELECT scope_id FROM audio_assets LIMIT 0; SELECT scope_id FROM resource_reservations LIMIT 0; SELECT user_id,membership_version FROM canvas_edit_leases LIMIT 0; SELECT user_id FROM canvas_save_requests LIMIT 0; SELECT id,version FROM teams LIMIT 0; SELECT id,kind FROM resource_scopes LIMIT 0; SELECT team_id,user_id,version FROM team_members LIMIT 0; SELECT id,status FROM team_invitations LIMIT 0; SELECT id FROM team_audits LIMIT 0; SELECT asset_id FROM canvas_node_model_assets LIMIT 0; SELECT asset_id,source_hash FROM director_model_sources LIMIT 0; SELECT director_canvas_id,director_node_id FROM studio_projects LIMIT 0; SELECT id FROM diagnostic_runs LIMIT 0; SELECT id FROM river_job LIMIT 0; SELECT id FROM users LIMIT 0; SELECT token_hash FROM sessions LIMIT 0; SELECT id, automatic_execution FROM agent_oauth_grants LIMIT 0; SELECT hash FROM agent_oauth_tokens LIMIT 0; SELECT session_id FROM agent_external_sessions LIMIT 0; SELECT token_hash FROM password_tokens LIMIT 0; SELECT key FROM auth_limits LIMIT 0; SELECT id FROM provider_connections LIMIT 0; SELECT id, upstream_model, chat_config FROM published_models LIMIT 0; SELECT id, image_operation, audio_mode FROM image_tasks LIMIT 0; SELECT task_id, output_index FROM audio_task_outputs LIMIT 0; SELECT task_id, output_index FROM image_task_outputs LIMIT 0; SELECT id FROM image_assets LIMIT 0; SELECT id FROM canvases LIMIT 0; SELECT id FROM canvas_nodes LIMIT 0; SELECT id FROM canvas_edges LIMIT 0; SELECT id, skill_id, title, todo_revision FROM agent_sessions LIMIT 0; SELECT id FROM agent_todos LIMIT 0; SELECT id, phase, event_cursor, skill_id, skill_revision, execution_generation, execution_source, wait_kind, wait_ids FROM agent_runs LIMIT 0; SELECT sequence, session_sequence FROM agent_events LIMIT 0; SELECT id FROM agent_messages LIMIT 0; SELECT id, preview_text FROM agent_steps LIMIT 0; SELECT id FROM agent_interactions LIMIT 0; SELECT session_id, sequence FROM agent_session_event_cursors LIMIT 0; SELECT id FROM agent_artifacts LIMIT 0; SELECT key FROM platform_settings LIMIT 0; SELECT id FROM storage_profiles LIMIT 0; SELECT task_id, asset_count FROM resource_reservations LIMIT 0; SELECT storage_profile_id FROM image_assets LIMIT 0; SELECT storage_profile_id FROM video_assets LIMIT 0")
	return err
}
