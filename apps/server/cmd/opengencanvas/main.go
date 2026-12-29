package main

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/riverqueue/river/rivertype"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/config"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi"
	agentapi "opengencanvas.local/server/internal/httpapi/agent"
	connectorsapi "opengencanvas.local/server/internal/httpapi/connectors"
	creditsapi "opengencanvas.local/server/internal/httpapi/credits"
	gatewayapi "opengencanvas.local/server/internal/httpapi/gateway"
	mediaapi "opengencanvas.local/server/internal/httpapi/media"
	modelsapi "opengencanvas.local/server/internal/httpapi/models"
	platformapi "opengencanvas.local/server/internal/httpapi/platform"
	studioapi "opengencanvas.local/server/internal/httpapi/studio"
	toolsapi "opengencanvas.local/server/internal/httpapi/tools"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/observability"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/relay"
	"opengencanvas.local/server/internal/skillruntime"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
	"opengencanvas.local/server/internal/studio"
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
	if command != "import-legacy-gateway" && !role(command).valid() && command != "migrate" &&
		command != "smoke" && command != "admin" {
		return fmt.Errorf("usage: opengencanvas [serve|api|worker-media|worker-agent|worker-system|migrate|" +
			"smoke|admin|gateway-models|import-legacy-gateway]")
	}
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	db, err := database.OpenWithPool(ctx, cfg.DatabaseURL, cfg.Pool)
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
		return fmt.Errorf("database schema unavailable; run opengencanvas migrate first")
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
	return runApplication(ctx, role(command), logger.With("role", command), cfg, db, accounts)
}

func runApplication(
	ctx context.Context, command role, logger *slog.Logger, cfg config.Config,
	db *database.DB, accounts *auth.Service,
) error {
	if command == "worker-agent" && cfg.AgentRuntimePath == "" {
		return fmt.Errorf("worker-agent requires AGENT_RUNTIME_PATH")
	}
	modelService, media, upstream, err := applicationServices(db, cfg)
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
	monitor, err := observability.New(ctx, string(command), db.SQL, logger, cfg.OTLPEndpoint)
	if err != nil {
		return err
	}
	defer monitor.Close()
	queues := command.queues(policySetting.Policy.Task, cfg.Pool.MaxOpen, logger)
	worker, err := jobs.NewClient(db, logger, queues, []rivertype.Middleware{monitor},
		jobs.Registration{Register: images.Register},
		jobs.Registration{Register: images.RegisterReconcile},
		jobs.Registration{Register: agents.RegisterSessionTitles},
		jobs.Registration{Register: agents.Register})
	if err != nil {
		return err
	}
	images.Queue, agents.Queue = worker, worker
	if command == "smoke" {
		smokeCtx, stop := context.WithTimeout(ctx, 30*time.Second)
		defer stop()
		if err := jobs.Smoke(smokeCtx, db, worker); err != nil {
			return err
		}
		logger.Info("diagnostic completed", "database", "ok", "river", "ok")
		return nil
	}
	if err := configureChannels(agents); err != nil {
		return err
	}
	if command.http() || command.agent() {
		if err := configureFeishu(accounts, media, agents, cfg); err != nil {
			return err
		}
	}
	var router *gin.Engine
	if command.http() {
		router = httpapi.NewObserved(func(ctx context.Context) error {
			return database.Ready(ctx, db)
		}, logger, monitor, accounts)
		platformapi.Register(router, accounts, policies, media, modelService)
		if err := registerModelServices(router, accounts, modelService, upstream, media); err != nil {
			return err
		}
		if err := registerCheckout(router, accounts); err != nil {
			return err
		}
		agentapi.Register(router, accounts, agents)
		connectorsapi.Register(router, accounts, agents)
		mediaapi.Register(router, accounts, images)
		toolsapi.Register(router, accounts, images)
		registerCanvasIntegrations(router, accounts, canvasService, agents.Feishu, cfg)
		studioapi.Register(router, accounts, studios, agents)
		if err := router.SetTrustedProxies(cfg.TrustedProxies); err != nil {
			return err
		}
	}
	return command.serve(ctx, cfg, router, worker, agents, logger, monitor)
}

func registerModelServices(router *gin.Engine, accounts *auth.Service, modelService *storefront.Service,
	upstream *apimart.Client, media *storage.Store) error {
	gatewayapi.RegisterDirectory(router, accounts, modelService.Directory, modelService)
	modelsapi.Register(router, accounts, modelService, media)
	plugins, err := relay.Load(os.Getenv("OPENGENCANVAS_RELAY_PLUGIN_DIR"))
	if err != nil {
		if plugins == nil {
			return err
		}
		slog.Warn("skipped invalid local relay plugins", "error", err)
	}
	modelsapi.RegisterRelays(router, accounts, &relay.Service{Plugins: plugins, Store: modelService, Client: upstream})
	gatewayapi.Register(router, accounts, modelService.Directory, upstream)
	creditsapi.Register(router, accounts, modelService, upstream, media)
	return nil
}

func applicationServices(db *database.DB, cfg config.Config) (
	*storefront.Service, *storage.Store, *apimart.Client, error,
) {
	directory, err := models.New(db.ORM, cfg.ModelEncryptionKey)
	if err != nil {
		return nil, nil, nil, err
	}
	modelService := &storefront.Service{Directory: directory}
	media, err := storage.New(db.ORM, directory, cfg.LocalStoragePath, cfg.OutboundDNSURL)
	if err != nil {
		return nil, nil, nil, fmt.Errorf("initialize local media storage failed")
	}
	upstream, err := apimart.NewWithDNS(cfg.OutboundDNSURL)
	if err != nil {
		return nil, nil, nil, err
	}
	return modelService, media, upstream, nil
}
