package shared

import (
	"errors"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/integrations/feishu"
	"opengencanvas.local/server/internal/plugins"
)

func PluginError(c *gin.Context, err error) {
	if transport.PlatformError(c, err) {
		return
	}
	status := 0
	switch {
	case errors.Is(err, plugins.ErrInvalid), errors.Is(err, feishu.ErrInvalid):
		status = 400
	case errors.Is(err, plugins.ErrNotFound):
		status = 404
	case errors.Is(err, plugins.ErrConflict), errors.Is(err, plugins.ErrChanged), errors.Is(err, feishu.ErrConflict),
		errors.Is(err, feishu.ErrAuthorization), errors.Is(err, feishu.ErrBusy):
		status = 409
	case errors.Is(err, plugins.ErrDisabled), errors.Is(err, plugins.ErrTool), errors.Is(err, feishu.ErrPermission),
		errors.Is(err, feishu.ErrCapability), errors.Is(err, feishu.ErrScope), errors.Is(err, feishu.ErrAccount):
		status = 403
	case errors.Is(err, plugins.ErrUnavailable), errors.Is(err, feishu.ErrUnavailable):
		status = 503
	case errors.Is(err, feishu.ErrProvider):
		status = 502
	}
	if status == 0 {
		transport.Fail(c, err)
		return
	}
	c.AbortWithStatusJSON(status, gin.H{"error": plugins.ErrorCode(err)})
}
