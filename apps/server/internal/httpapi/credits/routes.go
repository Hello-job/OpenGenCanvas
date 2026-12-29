package creditsapi

import (
	"strconv"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

func creditFail(c *gin.Context, e error) {
	if shared.ScopeError(c, e) || shared.CreditError(c, e) {
		return
	}
	shared.ModelError(c, e)
}

func creditOffset(c *gin.Context) (int, bool) {
	raw := c.DefaultQuery("offset", "0")
	n, e := strconv.Atoi(raw)
	if e != nil || n < 0 || n > 1000000 {
		creditFail(c, credits.ErrInvalid)
		return 0, false
	}
	return n, true
}

func Register(
	r *gin.Engine, accounts *auth.Service, modelService *storefront.Service,
	upstream *apimart.Client, store *storage.Store,
) {
	s := &credits.Service{DB: accounts.DB, Models: modelService, APIMart: upstream, Storage: store}
	csrf, authenticated, adminOnly := shared.AccountMiddleware(accounts)
	api := r.Group("/api/v1", csrf, authenticated)
	accounts.OnCreate = credits.GrantSignup
	registerScopeCredits(api, s)
	adminAPI := api.Group("/admin/credits", adminOnly)
	retail := api.Group("/admin/retail", adminOnly)
	for _, path := range []string{"/listings", "/listings/preview"} {
		retail.POST(path, func(c *gin.Context) {
			var input credits.ListingBatch
			if !transport.BindWithLimit(c, &input, 512*1024) {
				return
			}
			items, err := s.ChangeListings(c.Request.Context(), creditActor(c), input, path == "/listings/preview")
			if err != nil {
				creditFail(c, err)
				return
			}
			c.JSON(200, gin.H{"items": items})
		})
	}
	registerSales(adminAPI, s)
	registerAdminCredits(adminAPI, s)
	registerProcurement(adminAPI, s)
	registerCommerce(r, api, adminAPI, s, accounts.PublicURL)
	registerPriceRoutes(adminAPI, s)
	registerProviderPrices(adminAPI, s)
}

func creditActor(c *gin.Context) string { return c.MustGet("user").(auth.User).ID }

func registerScopeCredits(api *gin.RouterGroup, s *credits.Service) {
	api.GET("/scopes/:scopeId/credits", func(c *gin.Context) {
		v, e := s.Overview(c.Request.Context(), creditActor(c), c.Param("scopeId"), false)
		if e != nil {
			creditFail(c, e)
			return
		}
		c.JSON(200, v)
	})
	api.GET("/scopes/:scopeId/credit-statements", func(c *gin.Context) {
		offset, ok := creditOffset(c)
		if !ok {
			return
		}
		v, e := s.Statements(c.Request.Context(), creditActor(c), c.Param("scopeId"), offset, false)
		if e != nil {
			creditFail(c, e)
			return
		}
		c.JSON(200, gin.H{"items": v})
	})
	api.POST("/scopes/:scopeId/credit-transfers", func(c *gin.Context) {
		var in credits.Mutation
		if !transport.BindWithLimit(c, &in, 4096) {
			return
		}
		v, e := s.Mutate(c.Request.Context(), creditActor(c), c.Param("scopeId"), in, false)
		if e != nil {
			creditFail(c, e)
			return
		}
		c.JSON(200, v)
	})
	api.POST("/credit-quotes", func(c *gin.Context) {
		var in credits.QuoteInput
		if !transport.BindWithLimit(c, &in, 65536) {
			return
		}
		v, e := s.Quote(c.Request.Context(), creditActor(c), in)
		if e != nil {
			creditFail(c, e)
			return
		}
		c.JSON(200, v)
	})
	api.POST("/credit-estimates", func(c *gin.Context) {
		var in credits.EstimateInput
		if !transport.BindWithLimit(c, &in, 65536) {
			return
		}
		v, e := s.Estimate(c.Request.Context(), creditActor(c), in)
		if e != nil {
			creditFail(c, e)
			return
		}
		c.JSON(200, v)
	})
	api.GET("/scopes/:scopeId/credit-executions", func(c *gin.Context) {
		var v credits.ExecutionPage
		var e error
		switch c.Query("view") {
		case "orders":
			v, e = s.OrdersByExecution(
				c.Request.Context(),
				creditActor(c),
				c.Param("scopeId"),
				c.Query("cursor"),
				c.Query("state"),
			)
		case "":
			v, e = s.Executions(
				c.Request.Context(),
				creditActor(c),
				c.Param("scopeId"),
				c.Query("cursor"),
				c.Query("state"),
				false,
			)
		default:
			e = credits.ErrInvalid
		}
		if e != nil {
			creditFail(c, e)
			return
		}
		c.JSON(200, v)
	})
}

func registerAdminCredits(adminAPI *gin.RouterGroup, s *credits.Service) {
	adminAPI.GET("/scopes", func(c *gin.Context) {
		offset, ok := creditOffset(c)
		if !ok {
			return
		}
		v, e := s.Scopes(c.Request.Context(), creditActor(c), c.Query("search"), offset)
		if e != nil {
			creditFail(c, e)
			return
		}
		c.JSON(200, v)
	})
	adminAPI.GET("/scopes/:scopeId", func(c *gin.Context) {
		v, e := s.Overview(c.Request.Context(), creditActor(c), c.Param("scopeId"), true)
		if e != nil {
			creditFail(c, e)
			return
		}
		c.JSON(200, v)
	})
	adminAPI.GET("/scopes/:scopeId/statements", func(c *gin.Context) {
		offset, ok := creditOffset(c)
		if !ok {
			return
		}
		v, e := s.Statements(c.Request.Context(), creditActor(c), c.Param("scopeId"), offset, true)
		if e != nil {
			creditFail(c, e)
			return
		}
		c.JSON(200, gin.H{"items": v})
	})
	adminAPI.POST("/scopes/:scopeId/adjustments", func(c *gin.Context) {
		var in credits.Mutation
		if !transport.BindWithLimit(c, &in, 4096) {
			return
		}
		v, e := s.Mutate(c.Request.Context(), creditActor(c), c.Param("scopeId"), in, true)
		if e != nil {
			creditFail(c, e)
			return
		}
		c.JSON(200, v)
	})
	registerExecutionReview(adminAPI, s)
}
func registerExecutionReview(adminAPI *gin.RouterGroup, s *credits.Service) {
	executionList := func(c *gin.Context) {
		minutes, err := strconv.Atoi(c.DefaultQuery("heldMinutes", "0"))
		if err != nil {
			creditFail(c, credits.ErrInvalid)
			return
		}
		v, e := s.ReviewExecutions(
			c.Request.Context(), creditActor(c), c.Param("scopeId"), c.Query("cursor"), c.Query("state"),
			credits.ReviewFilter{Minutes: minutes, Owner: c.Query("reviewer")},
		)
		if e != nil {
			creditFail(c, e)
			return
		}
		c.JSON(200, v)
	}
	adminAPI.GET("/scopes/:scopeId/executions", executionList)
	adminAPI.GET("/executions", executionList)
	adminAPI.POST("/executions/:id/review", func(c *gin.Context) {
		var in credits.ReviewInput
		if !transport.BindWithLimit(c, &in, 4096) {
			return
		}
		v, err := s.Review(c.Request.Context(), creditActor(c), c.Param("id"), in)
		if err != nil {
			creditFail(c, err)
			return
		}
		c.JSON(200, v)
	})
	adminAPI.POST("/executions/reconcile-batch", func(c *gin.Context) {
		var in credits.BatchReconcileInput
		if !transport.BindWithLimit(c, &in, 65536) {
			return
		}
		items, err := s.ReconcileBatch(c.Request.Context(), creditActor(c), in)
		if err != nil {
			creditFail(c, err)
			return
		}
		c.JSON(200, gin.H{"items": items})
	})
	adminAPI.POST("/executions/:id/reconcile", func(c *gin.Context) {
		var in credits.ReconcileInput
		if !transport.BindWithLimit(c, &in, 4096) {
			return
		}
		v, e := s.Reconcile(c.Request.Context(), creditActor(c), c.Param("id"), in)
		if e != nil {
			creditFail(c, e)
			return
		}
		c.JSON(200, v)
	})
}

func registerPriceRoutes(api *gin.RouterGroup, s *credits.Service) {
	api.GET("/prices", func(c *gin.Context) {
		v, e := s.Prices(c.Request.Context(), creditActor(c))
		if e != nil {
			creditFail(c, e)
			return
		}
		c.JSON(200, gin.H{"items": v})
	})
	api.GET("/prices/:modelId/revision", func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		revision, err := s.PriceRevision(c.Request.Context(), creditActor(c), c.Param("modelId"))
		if err != nil {
			creditFail(c, err)
			return
		}
		c.JSON(200, gin.H{"templateRevision": revision})
	})
	api.PUT("/prices/:modelId", func(c *gin.Context) {
		var in credits.PriceInput
		if !transport.BindWithLimit(c, &in, 65536) {
			return
		}
		v, e := s.Publish(c.Request.Context(), creditActor(c), c.Param("modelId"), in)
		if e != nil {
			creditFail(c, e)
			return
		}
		c.JSON(200, v)
	})
	api.PUT("/prices/:modelId/estimate-plugin", func(c *gin.Context) {
		var in credits.EstimatePluginUpdate
		if !transport.BindWithLimit(c, &in, 8192) {
			return
		}
		v, err := s.UpdateEstimatePlugin(c.Request.Context(), creditActor(c), c.Param("modelId"), in)
		if err != nil {
			creditFail(c, err)
			return
		}
		c.JSON(200, v)
	})
	api.PUT("/prices/:modelId/gateway", func(c *gin.Context) {
		var in credits.GatewayPriceInput
		if !transport.BindWithLimit(c, &in, 32768) {
			return
		}
		v, err := s.PublishGatewayPrice(c.Request.Context(), creditActor(c), c.Param("modelId"), in)
		if err != nil {
			creditFail(c, err)
			return
		}
		c.JSON(200, v)
	})
	api.POST("/prices/:modelId/preview", func(c *gin.Context) {
		var in credits.PricePreviewInput
		if !transport.BindWithLimit(c, &in, 65536) {
			return
		}
		v, err := s.Preview(c.Request.Context(), creditActor(c), c.Param("modelId"), in)
		if err != nil {
			creditFail(c, err)
			return
		}
		c.JSON(200, v)
	})
	api.POST("/prices/:modelId/supplier-quote", func(c *gin.Context) {
		var in credits.PriceSample
		if !transport.BindWithLimit(c, &in, 8192) {
			return
		}
		v, err := s.SupplierQuote(c.Request.Context(), creditActor(c), c.Param("modelId"), in)
		if err != nil {
			creditFail(c, err)
			return
		}
		c.JSON(200, v)
	})
}
