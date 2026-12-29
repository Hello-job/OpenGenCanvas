package shared

import (
	"errors"
	"strconv"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/credits"
)

// Non-browser integrations upgrade alongside the API. Explicitly incompatible units always fail.
func OutdatedCreditScale(c *gin.Context) bool {
	scale := c.GetHeader("X-OpenGenCanvas-Credit-Scale")
	return (scale != "" || c.GetHeader("Sec-Fetch-Mode") != "") && scale != strconv.Itoa(credits.Scale)
}
func CreditError(c *gin.Context, err error) bool {
	var pending *credits.ConfirmationRequired
	if errors.As(err, &pending) {
		body := gin.H{"error": pending.Error(), "confirmation": pending}
		if OutdatedCreditScale(c) {
			delete(body, "confirmation")
		}
		if OutdatedCreditScale(c) || c.GetHeader("X-OpenGenCanvas-Credit-Confirmation") == "" {
			body["message"] = "请更新客户端并重新确认积分"
		}
		c.AbortWithStatusJSON(409, body)
		return true
	}
	status := 0
	switch {
	case errors.Is(err, credits.ErrInvalid), errors.Is(err, credits.ErrCostInputs),
		errors.Is(err, credits.ErrConversion), errors.Is(err, credits.ErrProgram):
		status = 400
	case errors.Is(err, credits.ErrForbidden), errors.Is(err, auth.ErrForbidden):
		status = 403
	case errors.Is(err, credits.ErrConflict), errors.Is(err, credits.ErrQuote),
		errors.Is(err, credits.ErrConversationBusy):
		status = 409
	case errors.Is(err, credits.ErrRunLimit), errors.Is(err, credits.ErrFunds),
		errors.Is(err, credits.ErrPricing), errors.Is(err, credits.ErrMetered):
		status = 422
	case errors.Is(err, credits.ErrCostMissing):
		status = 422
	case errors.Is(err, credits.ErrLedger):
		status = 503
	case errors.Is(err, credits.ErrSupplierUnavailable):
		status = 502
	}
	if status == 0 {
		return false
	}
	c.AbortWithStatusJSON(status, gin.H{"error": err.Error()})
	return true
}
