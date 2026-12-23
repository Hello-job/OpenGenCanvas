package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/riverqueue/river"

	"openmera.local/server/internal/agent"
	"openmera.local/server/internal/apimart"
	"openmera.local/server/internal/auth"
	"openmera.local/server/internal/canvas"
	"openmera.local/server/internal/config"
	"openmera.local/server/internal/credits"
	"openmera.local/server/internal/database"
	"openmera.local/server/internal/generation"
	"openmera.local/server/internal/httpapi"
	agentapi "openmera.local/server/internal/httpapi/agent"
	connectorsapi "openmera.local/server/internal/httpapi/connectors"
	creditsapi "openmera.local/server/internal/httpapi/credits"
	gatewayapi "openmera.local/server/internal/httpapi/gateway"
	mediaapi "openmera.local/server/internal/httpapi/media"
	modelsapi "openmera.local/server/internal/httpapi/models"
	platformapi "openmera.local/server/internal/httpapi/platform"
	studioapi "openmera.local/server/internal/httpapi/studio"
	toolsapi "openmera.local/server/internal/httpapi/tools"
	"openmera.local/server/internal/jobs"
	"openmera.local/server/internal/models"
	"openmera.local/server/internal/platform"
	"openmera.local/server/internal/skillruntime"
	"openmera.local/server/internal/storage"
	"openmera.local/server/internal/storefront"
	"openmera.local/server/internal/studio"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	if err := run(logger); err != nil {
		logger.Error("command failed", "error", err)
		os.Exit(1)
	}
}

func run(logger *slog.Logger) error {
	command := "serve"
	if len(os.Args) > 1 {
		command = os.Args[1]
	}
	if command == "gateway-models" {
		return listGatewayModels()
	}
	if command != "import-legacy-gateway" && command != "serve" && command != "migrate" &&
		command != "smoke" && command != "admin" {
		return fmt.Errorf("usage: openmera [serve|migrate|smoke|admin|" +
			"gateway-models|import-legacy-gateway]")
	}
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	db, err := database.Open(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer db.Close()
	if command == "migrate" {
		migrationCtx, stop := context.WithTimeout(ctx, 2*time.Minute)
		defer stop()
		return database.Migrate(migrationCtx, db)
	}
	checkCtx, stop := context.WithTimeout(ctx, 5*time.Second)
	err = database.Ready(checkCtx, db)
	stop()
	if err != nil {
		return fmt.Errorf("database schema unavailable; run openmera migrate first")
	}
	if command == "import-legacy-gateway" {
		return importLegacyGateway(ctx, db, cfg.ModelEncryptionKey)
	}
	accounts, err := newAccounts(cfg, db)
	if err != nil {
		return err
	}
	if command == "admin" {
		return adminCommand(ctx, accounts, os.Args[2:])
	}
	return runApplication(ctx, command, logger, cfg, db, accounts)
}

func runApplication(
	ctx context.Context, command string, logger *slog.Logger, cfg config.Config,
	db *database.DB, accounts *auth.Service,
) error {
	directory, err := models.New(db.ORM, cfg.ModelEncryptionKey)
	if err != nil {
		return err
	}
	modelService := &storefront.Service{Directory: directory}
	media, err := storage.New(db.ORM, directory, cfg.LocalStoragePath, cfg.OutboundDNSURL)
	if err != nil {
		return fmt.Errorf("initialize local media storage failed")
	}
	upstream, err := apimart.NewWithDNS(cfg.OutboundDNSURL)
	if err != nil {
		return err
	}
	canvasService := canvas.New(db.ORM)
	images := generation.New(db, modelService, upstream, media)
	images.Canvases = canvasService
	images.InputBaseURL = cfg.PublicURL
	agents, err := agent.New(db, modelService, cfg.AgentNodeBin, cfg.AgentRuntimePath, cfg.OutboundDNSURL)
	if err != nil {
		return err
	}
	agents.MemoryDatabaseURL = cfg.DatabaseURL
	agents.TitleConnectionID, agents.TitleModel = cfg.AgentTitleConnectionID, cfg.AgentTitleModel
	agents.Media = images
	studios := &studio.Service{DB: db.ORM, Storage: media, Sandbox: studio.Sandbox{Docker: cfg.StudioDockerBin, Image: cfg.StudioSandboxImage}}
	agents.Studios, agents.SkillSandbox = studios, skillruntime.Sandbox{
		Docker: cfg.StudioDockerBin, Image: cfg.SkillSandboxImage,
	}
	canvasService.ScriptResult = agents.ResolveScriptResult
	policies := &platform.Service{DB: db.ORM}
	policySetting, err := policies.Get(ctx)
	if err != nil {
		return err
	}
	worker, err := jobs.NewWithQueues(db, logger,
		jobs.Registration{Queue: "images", Register: images.Register,
			MaxWorkers: policySetting.Policy.Task.ImageWorkers},
		jobs.Registration{Queue: "image-reconcile", Register: images.RegisterReconcile, MaxWorkers: 2},
		jobs.Registration{Queue: agent.SessionTitleQueue, Register: agents.RegisterSessionTitles, MaxWorkers: 2},
		jobs.Registration{Queue: "agents", Register: agents.Register,
			MaxWorkers: policySetting.Policy.Task.AgentWorkers})
	if err != nil {
		return err
	}
	images.Queue = worker
	agents.Queue = worker
	if command == "smoke" {
		smokeCtx, stop := context.WithTimeout(ctx, 30*time.Second)
		defer stop()
		if err := jobs.Smoke(smokeCtx, db, worker); err != nil {
			return err
		}
		logger.Info("diagnostic completed", "database", "ok", "river", "ok")
		return nil
	}
	router := httpapi.New(func(ctx context.Context) error { return database.Ready(ctx, db) }, logger, accounts)
	platformapi.Register(router, accounts, policies, media, modelService)
	gatewayapi.RegisterDirectory(router, accounts, directory, modelService)
	modelsapi.Register(router, accounts, modelService, media)

	if err := registerCheckout(router, accounts); err != nil {
		return err
	}
	if err := registerChannelServices(ctx, agents, logger); err != nil {
		return err
	}
	gatewayapi.Register(router, accounts, directory, upstream)
	creditsapi.Register(router, accounts, modelService, upstream, media)
	go (&credits.Service{DB: db.ORM, Models: modelService}).RunPayments(ctx, logger)
	agentapi.Register(router, accounts, agents)
	connectorsapi.Register(router, accounts, agents)
	mediaapi.Register(router, accounts, images)
	toolsapi.Register(router, accounts, images)
	if err := registerCanvasIntegrations(router, accounts, media, canvasService, agents, cfg); err != nil {
		return err
	}
	studioapi.Register(router, accounts, studios, agents)
	if err := router.SetTrustedProxies(cfg.TrustedProxies); err != nil {
		return err
	}
	return serveHTTP(ctx, cfg.HTTPAddr, router, worker, logger)
}

func serveHTTP(ctx context.Context, address string, router http.Handler, worker *river.Client[*sql.Tx],
	logger *slog.Logger,
) error {
	if err := worker.Start(ctx); err != nil {
		return err
	}
	server := &http.Server{Addr: address,
		Handler:           router,
		ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second,
		WriteTimeout: 11 * time.Minute, IdleTimeout: 60 * time.Second,
	}
	failed := make(chan error, 1)
	go func() { failed <- server.ListenAndServe() }()
	logger.Info("API and River worker started", "address", address)
	var serveErr error
	select {
	case <-ctx.Done():
	case serveErr = <-failed:
	}
	shutdownCtx, done := context.WithTimeout(context.Background(), 20*time.Second)
	defer done()
	httpErr := server.Shutdown(shutdownCtx)
	workerErr := worker.Stop(shutdownCtx)
	if workerErr != nil {
		_ = worker.StopAndCancel(context.Background())
	}
	if errors.Is(serveErr, http.ErrServerClosed) {
		serveErr = nil
	}
	return errors.Join(serveErr, httpErr, workerErr)
}
