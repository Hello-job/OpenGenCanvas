package transport

import (
	"errors"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/storage"
)

func Fail(c *gin.Context, err error) {
	status := 500
	code := "internal_error"
	switch {
	case errors.Is(err, auth.ErrGoogleDisabled), errors.Is(err, auth.ErrGoogleUnavailable):
		status = 503
		code = err.Error()
	case errors.Is(err, auth.ErrGoogleToken):
		status = 401
		code = err.Error()
	case errors.Is(err, auth.ErrGoogleUnlinked):
		status = 403
		code = err.Error()
	case errors.Is(err, auth.ErrGoogleChallenge):
		status = 400
		code = err.Error()
	case errors.Is(err, auth.ErrGoogleConflict):
		status = 409
		code = err.Error()
	case errors.Is(err, auth.ErrUnauthorized):
		status = 401
		code = err.Error()
	case errors.Is(err, auth.ErrCredentials):
		status = 401
		code = err.Error()
	case errors.Is(err, auth.ErrForbidden):
		status = 403
		code = err.Error()
	case errors.Is(err, auth.ErrInvalid), errors.Is(err, auth.ErrToken):
		status = 400
		code = err.Error()
	case errors.Is(err, auth.ErrConflict), errors.Is(err, auth.ErrLastAdmin), errors.Is(err, auth.ErrUserVersion):
		status = 409
		code = err.Error()
	case errors.Is(err, auth.ErrLimited):
		status = 429
		code = err.Error()
		c.Header("Retry-After", "900")
	}
	c.AbortWithStatusJSON(status, gin.H{"error": code})
}

func ModelError(c *gin.Context, err error) {
	if PlatformError(c, err) {
		return
	}
	status := 500
	code := "internal_error"
	switch {
	case errors.Is(err, models.ErrInvalid), errors.Is(err, models.ErrDocumentLimit):
		status = 400
		code = err.Error()
	case errors.Is(err, models.ErrConflict), errors.Is(err, models.ErrDuplicate):
		status = 409
		code = err.Error()
	case errors.Is(err, models.ErrNotFound):
		status = 404
		code = err.Error()
	case errors.Is(err, models.ErrKey):
		status = 503
		code = err.Error()
	}
	c.AbortWithStatusJSON(status, gin.H{"error": code})
}

func PlatformError(c *gin.Context, e error) bool {
	status := 0
	switch {
	case errors.Is(e, platform.ErrInvalid):
		status = 400
	case errors.Is(e, platform.ErrForbidden):
		status = 403
	case errors.Is(e, platform.ErrConflict):
		status = 409
	case errors.Is(e, platform.ErrQuota):
		status = 422
	case errors.Is(e, platform.ErrRate):
		status = 429
	case errors.Is(e, platform.ErrCircuit), errors.Is(e, storage.ErrUnavailable), errors.Is(e, storage.ErrTest):
		status = 503
	}
	if status == 0 {
		return false
	}
	c.AbortWithStatusJSON(status, gin.H{"error": e.Error()})
	return true
}
