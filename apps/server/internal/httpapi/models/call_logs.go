package modelsapi

import (
	"bytes"
	"encoding/csv"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

func registerCallLogs(admin *gin.RouterGroup, s *storefront.Service, stores []*storage.Store) {
	group := admin.Group("/api-call-logs")
	registerCallReports(group, s)
	group.GET("", func(c *gin.Context) {
		filter, err := callFilter(c)
		if err != nil {
			shared.ModelError(c, err)
			return
		}
		out, err := s.CallLogs(c.Request.Context(), filter)
		callJSON(c, out, err)
	})
	group.GET("/analytics", func(c *gin.Context) {
		filter, err := callFilter(c)
		if err != nil {
			shared.ModelError(c, err)
			return
		}
		out, err := s.CallAnalytics(c.Request.Context(), filter)
		callJSON(c, out, err)
	})
	group.GET("/export", func(c *gin.Context) {
		exportCallLogs(c, s)
	})
	group.GET("/detail", func(c *gin.Context) {
		out, err := s.CallLogDetail(c.Request.Context(), c.Query("business"), callAttempt(c))
		callJSON(c, out, err)
	})
	group.GET("/requests", func(c *gin.Context) {
		before, err := strconv.ParseInt(c.DefaultQuery("before", "0"), 10, 64)
		if err != nil {
			shared.ModelError(c, models.ErrInvalid)
			return
		}
		out, err := s.CallRequests(c.Request.Context(), c.Query("business"), callAttempt(c), c.Query("kind"), before)
		callJSON(c, out, err)
	})
	group.GET("/asset/:id", func(c *gin.Context) {
		if len(stores) == 0 || stores[0] == nil {
			c.Status(http.StatusServiceUnavailable)
			return
		}
		u := c.MustGet("user").(auth.User)
		a, err := s.CallLogMedia(c.Request.Context(), u.ID, c.Query("business"), callAttempt(c), c.Param("id"))
		if err != nil {
			shared.ModelError(c, err)
			return
		}
		shared.ServeAsset(c, stores[0], a)
	})
}

func callJSON(c *gin.Context, data any, err error) {
	if err != nil {
		shared.ModelError(c, err)
		return
	}
	c.JSON(http.StatusOK, data)
}

func callAttempt(c *gin.Context) int {
	attempt, _ := strconv.Atoi(c.Query("attempt"))
	return attempt
}

func callFilter(c *gin.Context) (storefront.CallLogFilter, error) {
	now := time.Now().UTC()
	to, e := time.Parse(time.RFC3339, c.DefaultQuery("to", now.Format(time.RFC3339Nano)))
	if e != nil {
		return storefront.CallLogFilter{}, models.ErrInvalid
	}
	from, e := time.Parse(time.RFC3339, c.DefaultQuery("from", to.Add(-7*24*time.Hour).Format(time.RFC3339Nano)))
	if e != nil {
		return storefront.CallLogFilter{}, models.ErrInvalid
	}
	offset, e := strconv.Atoi(c.DefaultQuery("offset", "0"))
	if e != nil {
		return storefront.CallLogFilter{}, models.ErrInvalid
	}
	return storefront.CallLogFilter{From: from, To: to, Offset: offset, ChannelID: c.Query("channel"),
		ModelID: c.Query("model"), Status: c.Query("status"), OrderState: c.Query("orderState"),
		Request: strings.TrimSpace(c.Query("request"))}, nil
}

func exportCallLogs(c *gin.Context, s *storefront.Service) {
	filter, err := callFilter(c)
	if err != nil {
		shared.ModelError(c, err)
		return
	}
	rows, err := s.CallLogExport(c.Request.Context(), filter)
	if err != nil {
		shared.ModelError(c, err)
		return
	}
	var buf bytes.Buffer
	w := csv.NewWriter(&buf)
	_ = w.Write([]string{"business", "attempt", "model", "channel", "status", "reason", "request",
		"order", "actor", "wallet_state", "duration_ms", "started_at", "updated_at",
		"queue_ms", "provider_ms", "archive_ms"})
	for _, row := range rows {
		_ = w.Write(callCSVRow(row))
	}
	w.Flush()
	if err := w.Error(); err != nil {
		shared.ModelError(c, err)
		return
	}
	c.Header("Content-Disposition", `attachment; filename="api-call-logs.csv"`)
	c.Header("X-Content-Type-Options", "nosniff")
	c.Data(http.StatusOK, "text/csv; charset=utf-8", buf.Bytes())
}

func callCSVRow(row storefront.CallLog) []string {

	values := []string{row.BusinessID, strconv.Itoa(row.Attempt), row.ModelName, row.ConnectionName,
		row.Status, row.Reason, row.UpstreamRequestID, row.OrderID, row.ActorID, row.WalletState,
		csvMS(row.DurationMS), row.CreatedAt.Format(time.RFC3339Nano), row.UpdatedAt.Format(time.RFC3339Nano),
		csvMS(row.QueueMS), csvMS(row.ProviderMS), csvMS(row.ArchiveMS)}
	return safeCallCSV(values)
}

func safeCallCSV(values []string) []string {
	for i, val := range values {
		check := strings.TrimSpace(val)
		if (len(check) > 0 && strings.ContainsRune("=+-@", rune(check[0]))) || strings.ContainsAny(val, "\t\r\n") {
			values[i] = "'" + val
		}
	}
	return values
}

func csvMS(v *int64) string {
	if v == nil {
		return ""
	}
	return strconv.FormatInt(*v, 10)
}
