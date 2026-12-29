package modelsapi

import (
	"bytes"
	"encoding/csv"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/storefront"
)

func registerCallReports(group *gin.RouterGroup, s *storefront.Service) {
	group.GET("/upstream", func(c *gin.Context) {
		f, err := callFilter(c)
		if err != nil {
			shared.ModelError(c, err)
			return
		}
		out, err := s.RequestReport(c.Request.Context(), f, c.Query("kind"))
		c.Header("Cache-Control", "private, no-store")
		callJSON(c, out, err)
	})
	group.GET("/upstream/export", func(c *gin.Context) {
		f, err := callFilter(c)
		if err != nil {
			shared.ModelError(c, err)
			return
		}
		rows, err := s.RequestReportExport(c.Request.Context(), f, c.Query("kind"))
		writeCallReport(c, "upstream-requests.csv", upstreamReportHeaders, rows, upstreamReportRow, err)
	})
	group.GET("/reconciliation/export", func(c *gin.Context) {
		f, err := callFilter(c)
		if err != nil {
			shared.ModelError(c, err)
			return
		}
		rows, err := s.CallReconciliationExport(c.Request.Context(), f, c.Query("kind"))
		writeCallReport(c, "call-reconciliation.csv", reconciliationHeaders, rows, reconciliationRow, err)
	})
}

var upstreamReportHeaders = []string{
	"request_log_id", "request_started_at", "request_kind", "http_method", "http_status", "transport_failure",
	"request_duration_ms", "business_id", "attempt", "order_id", "connection_id", "connection_name",
	"channel_model_id", "model_id", "model_name", "dispatch_status", "upstream_request_id",
}

func upstreamReportRow(row storefront.CallRequestReportRow) []string {
	a := row.Dispatch
	var status string
	if row.StatusCode != nil {
		status = strconv.Itoa(*row.StatusCode)
	}
	return []string{strconv.FormatInt(row.ID, 10), row.StartedAt.UTC().Format(time.RFC3339Nano), row.Kind,
		row.Method, status, row.Failure, strconv.FormatInt(row.DurationMS, 10), a.BusinessID,
		strconv.Itoa(a.Attempt), a.OrderID, a.ConnectionID, a.ConnectionName, a.ChannelModelID,
		a.ModelID, a.ModelName, a.Status, a.UpstreamRequestID}
}

var reconciliationHeaders = []string{
	"business_id", "attempt", "dispatch_started_at", "dispatch_status", "upstream_request_id",
	"connection_id", "connection_name", "channel_model_id", "model_id", "model_name",
	"order_id", "parent_order_id", "scope_id", "actor_id", "quote_id", "billing_mode", "order_state", "upstream_state",
	"order_limit_microcredits", "order_consumed_microcredits", "reservation_id", "reservation_state",
	"wallet_consumed_microcredits", "wallet_refunded_microcredits",
	"purchase_status", "purchase_currency", "purchase_amount", "purchase_source",
	"purchase_evidence_id", "purchase_receipt_id",
}

func reconciliationRow(row storefront.CallReconciliationRow) []string {
	return []string{row.BusinessID, strconv.Itoa(row.Attempt), row.CreatedAt.UTC().Format(time.RFC3339Nano),
		row.Status, row.UpstreamRequestID, row.ConnectionID, row.ConnectionName, row.ChannelModelID,
		row.ModelID, row.ModelName, row.OrderID, row.ParentOrderID, row.ScopeID, row.ActorID, row.QuoteID,
		row.Mode, row.WalletState, row.UpstreamState, csvMS(row.OrderLimit), csvMS(row.OrderConsumed),
		row.ReservationID, row.ReservationState, csvMS(row.WalletConsumed), csvMS(row.WalletRefunded),
		row.PurchaseStatus, row.PurchaseCurrency, row.PurchaseAmount, row.PurchaseSource,
		row.PurchaseEvidenceID, row.PurchaseReceiptID}
}

func writeCallReport[T any](c *gin.Context, name string, headers []string, rows []T,
	row func(T) []string, err error,
) {
	if err != nil {
		shared.ModelError(c, err)
		return
	}
	var buf bytes.Buffer
	w := csv.NewWriter(&buf)
	_ = w.Write(headers)
	for _, item := range rows {
		_ = w.Write(safeCallCSV(row(item)))
	}
	w.Flush()
	if err := w.Error(); err != nil {
		shared.ModelError(c, err)
		return
	}
	c.Header("Cache-Control", "private, no-store")
	c.Header("Content-Disposition", `attachment; filename="`+name+`"`)
	c.Header("X-Content-Type-Options", "nosniff")
	c.Data(http.StatusOK, "text/csv; charset=utf-8", buf.Bytes())
}
