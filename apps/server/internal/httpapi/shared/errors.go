package shared

import (
	"errors"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/agent/skills"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/plugins"
	"opengencanvas.local/server/internal/storefront"
	"opengencanvas.local/server/internal/studio"
)

func ModelError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, storefront.ErrEcommerceChanged):
		c.AbortWithStatusJSON(409, gin.H{"error": err.Error()})
	case errors.Is(err, storefront.ErrEcommerceUnavailable):
		c.AbortWithStatusJSON(422, gin.H{"error": err.Error()})
	default:
		transport.ModelError(c, err)
	}
}

func CanvasError(c *gin.Context, e error) {
	if ScopeError(c, e) {
		return
	}
	if transport.PlatformError(c, e) {
		return
	}
	status, code := 500, "internal_error"
	switch {
	case errors.Is(e, canvas.ErrInvalid):
		status, code = 400, e.Error()
	case errors.Is(e, canvas.ErrNotFound):
		status, code = 404, e.Error()
	case errors.Is(e, canvas.ErrConflict):
		status, code = 409, e.Error()
	case errors.Is(e, canvas.ErrReadOnly), errors.Is(e, canvas.ErrNodeLocked):
		status, code = 423, e.Error()
	}
	c.AbortWithStatusJSON(status, gin.H{"error": code})
}

func GenerationError(c *gin.Context, err error) {
	if ScopeError(c, err) || transport.PlatformError(c, err) || CreditError(c, err) {
		return
	}
	status := 0
	switch {
	case errors.Is(err, generation.ErrRetakeDurationUnavailable), errors.Is(err, generation.ErrRetakeRange),
		errors.Is(err, generation.ErrRetakeClip), errors.Is(err, generation.ErrVoiceInvalid):
		status = 400
	case errors.Is(err, generation.ErrVoiceNotFound):
		status = 404
	case errors.Is(err, generation.ErrVoiceConflict):
		status = 409
	case errors.Is(err, generation.ErrToolLookup):
		status = 400
	case errors.Is(err, generation.ErrInvalid), errors.Is(err, generation.ErrStyleInvalid),
		errors.Is(err, assets.ErrInvalid):
		status = 400
	case errors.Is(err, generation.ErrNotFound):
		status = 404
	case errors.Is(err, generation.ErrConflict), errors.Is(err, generation.ErrStyleChanged),
		errors.Is(err, assets.ErrConflict):
		status = 409
	case errors.Is(err, generation.ErrVideoInputDelivery), errors.Is(err, generation.ErrRetakeMediaUnavailable):
		status = 503
	case errors.Is(err, generation.ErrBusy):
		status = 429
	}
	if status == 0 {
		if errors.Is(err, canvas.ErrInvalid) || errors.Is(err, canvas.ErrReadOnly) || errors.Is(err, canvas.ErrNodeLocked) || errors.Is(err, canvas.ErrConflict) || errors.Is(err, canvas.ErrNotFound) {
			CanvasError(c, err)
			return
		}
		ModelError(c, err)
		return
	}
	c.AbortWithStatusJSON(status, gin.H{"error": err.Error()})
}

func AgentError(c *gin.Context, e error) {
	if errors.Is(e, plugins.ErrInvalid) ||
		errors.Is(e, plugins.ErrConflict) ||
		errors.Is(e, plugins.ErrNotFound) ||
		errors.Is(e, plugins.ErrDisabled) ||
		errors.Is(e, plugins.ErrChanged) ||
		errors.Is(e, plugins.ErrTool) ||
		errors.Is(e, plugins.ErrUnavailable) {
		PluginError(c, e)
		return
	}
	if ScopeError(c, e) {
		return
	}
	status := 0
	switch {
	case errors.Is(e, agent.ErrToolSchema):
		status = 422
	case e.Error() == "invalid_skill_style", e.Error() == "skill_style_model_required",
		e.Error() == "skill_style_requires_context":
		status = 400
	case errors.Is(e, studio.ErrInvalid),
		errors.Is(e, agent.ErrInvalid),
		errors.Is(e, skills.ErrNotFound),
		errors.Is(e, skills.ErrPresentationInvalid),
		e.Error() == "agent_context_limit",
		e.Error() == "agent_image_limit",
		errors.Is(e, models.ErrDocumentLimit),
		e.Error() == "script_model_not_allowed":
		status = 400
	case errors.Is(e, studio.ErrNotFound), errors.Is(e, agent.ErrNotFound):
		status = 404
	case errors.Is(e, studio.ErrConflict), errors.Is(e, agent.ErrConflict), errors.Is(e, agent.ErrCanvasScope),
		errors.Is(e, agent.ErrBusy), errors.Is(e, skills.ErrChanged), errors.Is(e, skills.ErrPresentationConflict):
		status = 409
	case errors.Is(e, auth.ErrForbidden):
		status = 403
	case errors.Is(e, studio.ErrUnavailable), errors.Is(e, agent.ErrUnavailable), e.Error() == "script_video_decoder_unavailable":
		status = 503
	case e.Error() == "script_native_video_model_required", e.Error() == "script_native_video_delivery_required":
		status = 400
	case e.Error() == "script_video_decode_failed":
		status = 400
	}
	if status == 0 {
		GenerationError(c, e)
		return
	}
	c.AbortWithStatusJSON(status, gin.H{"error": e.Error()})
}
