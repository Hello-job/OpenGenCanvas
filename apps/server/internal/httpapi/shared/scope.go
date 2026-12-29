package shared

import (
	"errors"

	"github.com/gin-gonic/gin"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/teams"
)

func TeamError(c *gin.Context, err error) {
	status, code := 500, "internal_error"
	switch {
	case errors.Is(err, scope.ErrNotFound):
		status, code = 404, err.Error()
	case errors.Is(err, scope.ErrForbidden), errors.Is(err, scope.ErrArchived), errors.Is(err, scope.ErrResourcesUnavailable), errors.Is(err, scope.ErrFeatureUnavailable):
		status, code = 403, err.Error()
	case errors.Is(err, teams.ErrConflict):
		status, code = 409, err.Error()
	case errors.Is(err, teams.ErrInvalid), errors.Is(err, teams.ErrTarget):
		status, code = 400, err.Error()
	case errors.Is(err, teams.ErrInvitation):
		status, code = 404, err.Error()
	}
	c.AbortWithStatusJSON(status, gin.H{"error": code})
}

func ScopeError(c *gin.Context, err error) bool {
	if errors.Is(err, scope.ErrNotFound) || errors.Is(err, scope.ErrForbidden) || errors.Is(err, scope.ErrArchived) || errors.Is(err, scope.ErrResourcesUnavailable) || errors.Is(err, scope.ErrFeatureUnavailable) {
		TeamError(c, err)
		return true
	}
	return false
}

func RequestedScope(c *gin.Context) ([]string, bool) {
	ids, present := c.Request.URL.Query()["scopeId"]
	if !present {
		return nil, true
	}
	if len(ids) != 1 || ids[0] == "" {
		TeamError(c, scope.ErrNotFound)
		return nil, false
	}
	return ids, true
}
