package credits

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"
)

func aliText(v url.Values) []byte {
	fields := make([]string, 0, len(v))
	for k := range v {
		if v.Get(k) != "" {
			fields = append(fields, k)
		}
	}
	sort.Strings(fields)
	for i, k := range fields {
		fields[i] = k + "=" + v.Get(k)
	}
	return []byte(strings.Join(fields, "&"))
}

func aliAmount(n int64) string { return fmt.Sprintf("%d.%02d", n/100, n%100) }

func aliTime(raw string) time.Time {
	t, _ := time.ParseInLocation(paymentTime, raw, chinaDay)
	return t
}

func (c cashier) ali(ctx context.Context, method, notify string, in, out any) error {
	raw, err := json.Marshal(in)
	if err != nil {
		return err
	}
	fields := url.Values{"app_id": {c.App}, "method": {method}, "charset": {"utf-8"}, "sign_type": {"RSA2"},
		"format": {"JSON"}, "version": {"1.0"},
		"timestamp": {time.Now().In(chinaDay).Format(paymentTime)}, "biz_content": {string(raw)}}
	if notify != "" {
		fields.Set("notify_url", notify)
	}
	sig, err := signPayment(c.signing, aliText(fields))
	if err != nil {
		return ErrPayment
	}
	fields.Set("sign", sig)
	gateway := "https://openapi.alipay.com/gateway.do"
	if c.Sandbox {
		gateway = "https://openapi-sandbox.dl.alipaydev.com/gateway.do"
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, gateway, strings.NewReader(fields.Encode()))
	if err != nil {
		return ErrPayment
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded;charset=utf-8")
	b, _, err := paymentBody(req, 1<<20)
	var envelope map[string]json.RawMessage
	if err != nil || json.Unmarshal(b, &envelope) != nil {
		return ErrPayment
	}
	payload := envelope[strings.ReplaceAll(method, ".", "_")+"_response"]
	var signature string
	if json.Unmarshal(envelope["sign"], &signature) != nil || !verifyPayment(c.verify, payload, signature) {
		return ErrPayment
	}
	var result struct {
		Code string
		Sub  string `json:"sub_code"`
	}
	if json.Unmarshal(payload, &result) != nil {
		return ErrPayment
	}
	if result.Code == "40004" {
		return aliBusinessError(method, result.Sub)
	}
	if result.Code != "10000" || json.Unmarshal(payload, out) != nil {
		return ErrPayment
	}
	return nil
}

// Absence of the payment itself cannot authorize replay of a refund.
func aliBusinessError(method, sub string) error {
	switch method {
	case "alipay.trade.query":
		if sub == "ACQ.TRADE_NOT_EXIST" {
			return errTradeMissing
		}
	case "alipay.trade.fastpay.refund.query":
		if sub == "ACQ.REFUND_NOT_EXIST" || sub == "ACQ.REFUND_DETAIL_NOT_EXIST" {
			return errTradeMissing
		}
	case "alipay.trade.refund":
		if sub == "ACQ.SELLER_BALANCE_NOT_ENOUGH" {
			return errRefundRejected
		}
	}
	return ErrPayment
}

func (c cashier) aliCreate(ctx context.Context, o CommerceOrder, notify string) (string, error) {
	var out struct {
		QR    string `json:"qr_code"`
		Order string `json:"out_trade_no"`
	}
	in := map[string]string{"out_trade_no": compact(o.ID), "total_amount": aliAmount(o.AmountFen), "subject": o.Name,
		"seller_id": c.Merchant.Merchant, "time_expire": o.ExpiresAt.In(chinaDay).Format(paymentTime)}
	if err := c.ali(ctx, "alipay.trade.precreate", notify, in, &out); err != nil || out.Order != compact(o.ID) {
		return "", ErrPayment
	}
	return out.QR, nil
}

func (c cashier) aliNotify(o CommerceOrder, b []byte) (receipt, error) {
	v, err := url.ParseQuery(string(b))
	if err != nil {
		return receipt{}, ErrPayment
	}
	for _, vals := range v {
		if len(vals) != 1 {
			return receipt{}, ErrPayment
		}
	}
	sig := v.Get("sign")
	if v.Get("sign_type") != "RSA2" {
		return receipt{}, ErrPayment
	}
	v.Del("sign")
	v.Del("sign_type")
	if !verifyPayment(c.verify, aliText(v), sig) || v.Get("app_id") != c.App ||
		v.Get("seller_id") != c.Merchant.Merchant ||
		v.Get("out_trade_no") != compact(o.ID) || (v.Get("trade_status") != "TRADE_SUCCESS" &&
		v.Get("trade_status") != "TRADE_FINISHED") {
		return receipt{}, ErrPayment
	}
	return receipt{Order: o.ID, Trade: v.Get("trade_no"), Fen: fen(v.Get("total_amount")),
		At: aliTime(v.Get("gmt_payment")), Status: "paid"}, nil
}

func (c cashier) aliQuery(ctx context.Context, o CommerceOrder) (receipt, error) {
	var r struct {
		Order  string `json:"out_trade_no"`
		Trade  string `json:"trade_no"`
		Status string `json:"trade_status"`
		Amount string `json:"total_amount"`
		At     string `json:"send_pay_date"`
		Seller string `json:"seller_id"`
	}
	in := map[string]string{"out_trade_no": compact(o.ID)}
	if err := c.ali(ctx, "alipay.trade.query", "", in, &r); err != nil {
		return receipt{}, err
	}
	if r.Order != compact(o.ID) || (r.Seller != "" && r.Seller != c.Merchant.Merchant) {
		return receipt{}, ErrPayment
	}
	switch r.Status {
	case "WAIT_BUYER_PAY":
		return receipt{Status: "pending"}, nil
	case "TRADE_CLOSED":
		return receipt{Order: o.ID, Status: "closed"}, nil
	case "TRADE_SUCCESS", "TRADE_FINISHED":
		return receipt{Order: o.ID, Trade: r.Trade, Fen: fen(r.Amount), At: aliTime(r.At), Status: "paid"}, nil
	default:
		return receipt{}, ErrPayment
	}
}

func (c cashier) aliRefund(ctx context.Context, o CommerceOrder, f CommerceRefund, send bool) (bool, time.Time,
	error) {
	request := compact(f.ID)
	if send {
		in := map[string]any{"trade_no": *o.Trade, "out_request_no": request,
			"refund_amount": aliAmount(o.AmountFen),
			"refund_reason": f.Reason}
		var r struct {
			Trade string `json:"trade_no"`
			Order string `json:"out_trade_no"`
			Fee   string `json:"refund_fee"`
			At    string `json:"gmt_refund_pay"`
		}
		if err := c.ali(ctx, "alipay.trade.refund", "", in, &r); err != nil {
			if err == errRefundRejected {
				return false, time.Time{}, nil
			}
			return false, time.Time{}, err
		}
		if r.Trade != *o.Trade || r.Order != compact(o.ID) || fen(r.Fee) != o.AmountFen {
			return false, time.Time{}, ErrPayment
		}
		if at := aliTime(r.At); !at.IsZero() {
			return true, at, nil
		}
	}
	in := map[string]any{"trade_no": *o.Trade, "out_request_no": request,
		"query_options": []string{"gmt_refund_pay"}}
	var r struct {
		Trade   string `json:"trade_no"`
		Order   string `json:"out_trade_no"`
		Request string `json:"out_request_no"`
		Status  string `json:"refund_status"`
		Fee     string `json:"refund_amount"`
		At      string `json:"gmt_refund_pay"`
	}
	if err := c.ali(ctx, "alipay.trade.fastpay.refund.query", "", in, &r); err != nil {
		return false, time.Time{}, err
	}
	if r.Trade != *o.Trade || r.Order != compact(o.ID) || r.Request != request || fen(r.Fee) != o.AmountFen ||
		r.Status != "REFUND_SUCCESS" {
		return false, time.Time{}, ErrPayment
	}
	return true, aliTime(r.At), nil
}
