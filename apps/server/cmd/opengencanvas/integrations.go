package main

import (
	"github.com/gin-gonic/gin"
	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/config"
	canvasapi "opengencanvas.local/server/internal/httpapi/canvas"
	integrationsapi "opengencanvas.local/server/internal/httpapi/integrations"
	pluginsapi "opengencanvas.local/server/internal/httpapi/plugins"
	"opengencanvas.local/server/internal/integrations/feishu"
	"opengencanvas.local/server/internal/plugins"
	"opengencanvas.local/server/internal/storage"
)

func configureFeishu(accounts *auth.Service, media *storage.Store, agents *agent.Service, cfg config.Config) error {
	service, err := feishu.New(accounts.DB, &assets.Service{DB: accounts.DB, Storage: media}, feishu.Config{
		AppID: cfg.FeishuAppID, AppSecret: cfg.FeishuAppSecret, PublicURL: cfg.PublicURL,
		EncryptionKey: cfg.ModelEncryptionKey}, nil)
	if err != nil {
		return err
	}
	agents.Feishu = service
	return nil
}

func registerCanvasIntegrations(router *gin.Engine, accounts *auth.Service,
	canvases *canvas.Service, service *feishu.Service, cfg config.Config) {
	integrationsapi.Register(router, accounts, service)
	pluginsapi.Register(router, accounts, plugins.NewBuiltin(accounts.DB, service))
	canvasapi.Register(router, accounts, canvases)
	key := cfg.RealtimeProxyKey
	if key == "" {
		key = canvasapi.RealtimeProxyKey(cfg.ModelEncryptionKey)
	}
	canvasapi.RegisterRealtime(router, accounts, canvases, cfg.RealtimeInternalURL, key)
}
