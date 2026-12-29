package gatewayapi

import (
	"encoding/json"
	"errors"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/newapi"
)

func estimateTask(c *gin.Context, gateway *newapi.Client) {
	c.Header("Cache-Control", "private, no-store")
	var body json.RawMessage
	if !transport.BindWithLimit(c, &body, 65536) {
		return
	}
	estimate, err := gateway.EstimateTask(c.Request.Context(), c.Param("plugin"), body)
	if errors.Is(err, newapi.ErrTaskInput) {
		c.JSON(400, gin.H{"error": "invalid_gateway_quote"})
		return
	}
	if err != nil {
		c.JSON(502, gin.H{"error": "model_gateway_quote_unavailable"})
		return
	}
	c.JSON(200, estimate)
}
