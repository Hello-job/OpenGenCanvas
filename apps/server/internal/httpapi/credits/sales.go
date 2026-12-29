package creditsapi

import (
	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/sales"
)

func registerSales(api *gin.RouterGroup, s *credits.Service) {
	api.GET("/sales", func(c *gin.Context) {
		offset, ok := creditOffset(c)
		if !ok {
			return
		}
		v, e := s.SalesDirectory(c.Request.Context(), creditActor(c), c.Query("search"), offset)
		if e != nil {
			creditFail(c, e)
			return
		}
		c.JSON(200, v)
	})
	api.PUT("/sales", func(c *gin.Context) {
		var in struct {
			sales.Group
			Remove bool `json:"remove"`
		}
		if !transport.BindWithLimit(c, &in, 524288) {
			return
		}
		v, e := s.SaveSalesGroup(c.Request.Context(), creditActor(c), in.Group, in.Remove)
		if e != nil {
			creditFail(c, e)
			return
		}
		c.JSON(200, v)
	})
	api.PUT("/sales/platform", func(c *gin.Context) {
		var in sales.Platform
		if !transport.BindWithLimit(c, &in, 524288) {
			return
		}
		v, e := s.SavePlatformSales(c.Request.Context(), creditActor(c), in)
		if e != nil {
			creditFail(c, e)
			return
		}
		c.JSON(200, v)
	})
	api.PUT("/sales/member", func(c *gin.Context) {
		var in sales.Member
		if !transport.BindWithLimit(c, &in, 4096) {
			return
		}
		v, e := s.AssignGroup(c.Request.Context(), creditActor(c), in)
		if e != nil {
			creditFail(c, e)
			return
		}
		c.JSON(200, v)
	})
}
