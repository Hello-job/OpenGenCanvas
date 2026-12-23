package main

import (
	"github.com/gin-gonic/gin"
	"openmera.local/server/internal/agent"
	"openmera.local/server/internal/assets"
	"openmera.local/server/internal/auth"
	"openmera.local/server/internal/canvas"
	"openmera.local/server/internal/config"
	canvasapi "openmera.local/server/internal/httpapi/canvas"
	integrationsapi "openmera.local/server/internal/httpapi/integrations"
	pluginsapi "openmera.local/server/internal/httpapi/plugins"
	"openmera.local/server/internal/integrations/feishu"
	"openmera.local/server/internal/plugins"
	"openmera.local/server/internal/storage"
)

func registerCanvasIntegrations(router *gin.Engine, accounts *auth.Service, media *storage.Store,
	canvases *canvas.Service, agents *agent.Service, cfg config.Config) error {
	service, err := feishu.New(accounts.DB, &assets.Service{DB: accounts.DB, Storage: media}, feishu.Config{
		AppID: cfg.FeishuAppID, AppSecret: cfg.FeishuAppSecret, PublicURL: cfg.PublicURL,
		EncryptionKey: cfg.ModelEncryptionKey}, nil)
	if err != nil {
		return err
	}
	agents.Feishu = service
	integrationsapi.Register(router, accounts, service)
	pluginsapi.Register(router, accounts, plugins.NewBuiltin(accounts.DB, service))
	canvasapi.Register(router, accounts, canvases)
	key := cfg.RealtimeProxyKey
	if key == "" {
		key = canvasapi.RealtimeProxyKey(cfg.ModelEncryptionKey)
	}
	canvasapi.RegisterRealtime(router, accounts, canvases, cfg.RealtimeInternalURL, key)
	return nil
}
