package platformapi

import (
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
	"opengencanvas.local/server/internal/toolmedia"
)

func Register(r *gin.Engine, accounts *auth.Service, policies *platform.Service,
	store *storage.Store, catalogs ...*storefront.Service) {
	registerToolMedia(r, accounts, toolmedia.Service{DB: policies.DB, Store: store})
	csrf, authenticated, adminOnly := shared.AccountMiddleware(accounts)
	api := r.Group("/api/v1/admin/settings", csrf, authenticated, adminOnly)
	actor := func(c *gin.Context) string { return c.MustGet("user").(auth.User).ID }
	respond := func(c *gin.Context, value any, e error) {
		if e != nil {
			if !transport.PlatformError(c, e) {
				c.AbortWithStatusJSON(500, gin.H{"error": "internal_error"})
			}
			return
		}
		c.JSON(200, value)
	}
	api.GET("/runtime-policy", func(c *gin.Context) { value, e := policies.Get(c.Request.Context()); respond(c, value, e) })
	impact := func(c *gin.Context, db *gorm.DB) (credits.BillingImpact, error) {
		if len(catalogs) == 0 {
			return credits.BillingImpact{}, platform.ErrConflict
		}
		s := credits.Service{DB: db, Models: catalogs[0].WithDB(db)}
		return s.BillingImpact(c.Request.Context(), actor(c))
	}
	api.GET("/billing-impact", func(c *gin.Context) {
		value, err := impact(c, policies.DB)
		respond(c, value, err)
	})
	api.PUT("/runtime-policy", func(c *gin.Context) {
		var in policyUpdate
		if !transport.BindWithLimit(c, &in, 8192) {
			return
		}
		var value platform.PolicySetting
		ctx := c.Request.Context()
		e := policies.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
			if err := in.checkBillingChange(c, tx, impact); err != nil {
				return err
			}
			svc := *policies
			svc.DB = tx
			var err error
			value, err = svc.Update(ctx, actor(c), platform.PolicySetting{Version: in.Version, Policy: in.Policy})
			return err
		})
		respond(c, value, e)
	})
	r.GET("/api/v1/announcements/active", func(c *gin.Context) {
		value, e := policies.ActiveAnnouncement(c.Request.Context())
		respond(c, value, e)
	})
	api.GET("/announcement", func(c *gin.Context) {
		value, e := policies.GetAnnouncement(c.Request.Context())
		respond(c, value, e)
	})
	api.PUT("/announcement", func(c *gin.Context) {
		var in platform.AnnouncementInput
		if !transport.BindWithLimit(c, &in, 8192) {
			return
		}
		value, e := policies.UpdateAnnouncement(c.Request.Context(), actor(c), in)
		respond(c, value, e)
	})
	api.GET("/storage", func(c *gin.Context) { value, e := store.Get(c.Request.Context()); respond(c, value, e) })
	api.PUT("/storage", func(c *gin.Context) {
		var in storage.UpdateInput
		if !transport.BindWithLimit(c, &in, 8192) {
			return
		}
		value, e := store.Update(c.Request.Context(), actor(c), in)
		respond(c, value, e)
	})
	api.POST("/storage/test", func(c *gin.Context) {
		var in struct {
			Version int64 `json:"version"`
		}
		if !transport.BindWithLimit(c, &in, 1024) {
			return
		}
		value, e := store.Test(c.Request.Context(), actor(c), in.Version)
		respond(c, value, e)
	})
}

type policyUpdate struct {
	Version int64           `json:"version"`
	Preview string          `json:"preview,omitempty"`
	Policy  platform.Policy `json:"policy"`
}

func (in policyUpdate) checkBillingChange(c *gin.Context, tx *gorm.DB,
	impact func(*gin.Context, *gorm.DB) (credits.BillingImpact, error),
) error {
	if in.Policy.CreditBillingMode != platform.CreditBillingEnforced {
		return nil
	}
	current, err := platform.Read(tx)
	if err != nil {
		return err
	}
	if current.Policy.CreditBillingMode == platform.CreditBillingEnforced {
		return nil
	}
	// The preview used the persisted task limits. A single request
	// must not raise those limits while switching on charging.
	if in.Preview == "" || in.Policy.Task.AgentModelCalls != current.Policy.Task.AgentModelCalls ||
		in.Policy.Task.AgentOutputTokens != current.Policy.Task.AgentOutputTokens {
		return platform.ErrConflict
	}
	review, err := impact(c, tx)
	if err != nil {
		return err
	}
	if review.Preview != in.Preview || review.Version != in.Version {
		return platform.ErrConflict
	}
	return nil
}
