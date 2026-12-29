package gatewayapi

import (
	"context"
	"net/http"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/models"
)

// ChannelAdmin lets a host report which products an edit affects and block
// incompatible changes. A standalone gateway uses its own directory.
type ChannelAdmin interface {
	Connections(context.Context) ([]models.Connection, error)
	Models(context.Context) ([]models.Published, error)
	SaveConnection(context.Context, string, models.ConnectionInput) (models.Connection, error)
}

func RegisterDirectory(r *gin.Engine, accounts *auth.Service, s *models.Directory, channels ChannelAdmin) {
	csrf, authenticated, adminOnly := transport.AccountMiddleware(accounts, nil)
	admin := r.Group("/api/v1/admin", csrf, authenticated, adminOnly)
	registerChannelOperations(admin, s)
	admin.GET("/model-catalog", func(c *gin.Context) {
		c.JSON(200, gin.H{
			"templates": s.AdminCatalog(), "connectionPresets": s.ConnectionPresets(), "configured": s.Configured(),
		})
	})
	admin.GET("/connections", func(c *gin.Context) {
		rows, e := channels.Connections(c.Request.Context())
		if e != nil {
			transport.ModelError(c, e)
			return
		}
		c.JSON(200, gin.H{"connections": rows})
	})
	admin.PUT("/connection-order", func(c *gin.Context) {
		var in models.ConnectionOrder
		if !transport.BindWithLimit(c, &in, 128*1024) {
			return
		}
		if err := s.ReorderConnections(c.Request.Context(), in); err != nil {
			transport.ModelError(c, err)
			return
		}
		c.Status(204)
	})

	saveConnection := func(c *gin.Context) {
		var b models.ConnectionInput
		if !transport.BindWithLimit(c, &b, 128*1024) {
			return
		}
		row, e := channels.SaveConnection(c.Request.Context(), c.Param("id"), b)
		if e != nil {
			transport.ModelError(c, e)
			return
		}
		c.JSON(200, row)
	}
	admin.POST("/connections", saveConnection)
	admin.PUT("/connections/:id", saveConnection)
	admin.GET("/models", func(c *gin.Context) {
		rows, e := channels.Models(c.Request.Context())
		if e != nil {
			transport.ModelError(c, e)
			return
		}
		c.JSON(200, gin.H{"models": rows})
	})
	saveModel := func(c *gin.Context) {
		var b models.ModelInput
		if !transport.BindWithLimit(c, &b, 128*1024) {
			return
		}
		row, e := s.SaveModel(c.Request.Context(), c.Param("id"), b)
		if e != nil {
			transport.ModelError(c, e)
			return
		}
		c.JSON(200, row)
	}
	admin.POST("/models", saveModel)
	admin.PUT("/models/:id", saveModel)
	admin.PUT("/model-order", func(c *gin.Context) {
		var b struct {
			Items []models.OrderItem `json:"items"`
		}
		if !transport.BindWithLimit(c, &b, 128*1024) {
			return
		}
		if e := s.Reorder(c.Request.Context(), b.Items); e != nil {
			transport.ModelError(c, e)
			return
		}
		c.Status(204)
	})
}

func registerChannelOperations(admin *gin.RouterGroup, s *models.Directory) {
	admin.POST("/connections/:id/import", func(c *gin.Context) {
		var input struct {
			Version int64               `json:"version"`
			Models  []models.ModelInput `json:"models"`
		}
		if !transport.BindWithLimit(c, &input, 2<<20) {
			return
		}
		rows, err := s.ImportChannelModels(c.Request.Context(), c.Param("id"), input.Version, input.Models)
		if err != nil {
			transport.ModelError(c, err)
			return
		}
		c.JSON(200, gin.H{"models": rows})
	})
	admin.PUT("/models/:id/tags", func(c *gin.Context) {
		var in models.ChannelPresentationInput
		if transport.BindWithLimit(c, &in, 4096) {
			channelOperationResult(c, s.SetChannelPresentation(c.Request.Context(), c.Param("id"), in))
		}
	})
	admin.PUT("/connections/:id/model-order", func(c *gin.Context) {
		var in struct {
			Items []models.OrderItem `json:"items"`
		}
		if transport.BindWithLimit(c, &in, 128*1024) {
			channelOperationResult(c, s.ReorderChannelModels(c.Request.Context(), c.Param("id"), in.Items))
		}
	})
}

func channelOperationResult(c *gin.Context, err error) {
	if err != nil {
		transport.ModelError(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}
