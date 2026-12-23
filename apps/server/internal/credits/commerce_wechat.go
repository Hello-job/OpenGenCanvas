package credits

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"time"
)

func (c cashier) wxVerified(h http.Header, b []byte) bool {
	stamp, nonce := h.Get("Wechatpay-Timestamp"), h.Get("Wechatpay-Nonce")
	t, err := strconv.ParseInt(stamp, 10, 64)
	if err != nil || nonce == "" || h.Get("Wechatpay-Serial") != c.PlatformID {
		return false
	}
	delta := time.Since(time.Unix(t, 0))
	msg := []byte(stamp + "\n" + nonce + "\n" + string(b) + "\n")
	return delta >= -5*time.Minute && delta <= 5*time.Minute && verifyPayment(c.verify, msg,
		h.Get("Wechatpay-Signature"))
}

func (c cashier) wxRequest(ctx context.Context, path string, body any) (*http.Request, error) {
	method := http.MethodGet
	var raw []byte
	if body != nil {
		method = http.MethodPost
		var err error
		raw, err = json.Marshal(body)
		if err != nil {
			return nil, err
		}
	}
	req, err := http.NewRequestWithContext(ctx, method, "https://api.mch.weixin.qq.com"+path, bytes.NewReader(raw))
	if err != nil {
		return nil, ErrPayment
	}
	stamp, nonce := strconv.FormatInt(time.Now().Unix(), 10), compact(newID())
	msg := method + "\n" + path + "\n" + stamp + "\n" + nonce + "\n" + string(raw) + "\n"
	sig, err := signPayment(c.signing, []byte(msg))
	if err != nil {
		return nil, ErrPayment
	}
	const format = `WECHATPAY2-SHA256-RSA2048 mchid="%s",nonce_str="%s",timestamp="%s",serial_no="%s",signature="%s"`
	auth := fmt.Sprintf(format, c.Merchant.Merchant, nonce, stamp, c.Serial, sig)
	req.Header.Set("Authorization", auth)
	req.Header.Set("Wechatpay-Serial", c.PlatformID)
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Content-Type", "application/json")
	return req, nil
}

func (c cashier) wx(ctx context.Context, path string, body, out any) error {
	req, err := c.wxRequest(ctx, path, body)
	if err != nil {
		return err
	}
	b, h, status, err := paymentResponse(req, 1<<20)
	if err != nil || !c.wxVerified(h, b) {
		return ErrPayment
	}
	if status == 204 && out == nil && len(b) == 0 {
		return nil
	}
	if status == 404 && body == nil {
		var v struct{ Code string }
		if json.Unmarshal(b, &v) == nil {
			switch v.Code {
			case "ORDER_NOT_EXIST", "RESOURCE_NOT_EXISTS":
				return errTradeMissing
			}
		}
	}
	if status != 200 || out == nil || json.Unmarshal(b, out) != nil {
		return ErrPayment
	}
	return nil
}

func (c cashier) wxCreate(ctx context.Context, o CommerceOrder, notify string) (string, error) {
	var out struct {
		URL string `json:"code_url"`
	}
	in := map[string]any{"appid": c.App, "mchid": c.Merchant.Merchant, "description": o.Name,
		"out_trade_no": compact(o.ID), "notify_url": notify,
		"time_expire": o.ExpiresAt.Format(time.RFC3339),
		"amount":      map[string]any{"currency": "CNY", "total": o.AmountFen}}
	err := c.wx(ctx, "/v3/pay/transactions/native", in, &out)
	return out.URL, err
}

type wxTrade struct {
	Appid, Mchid string
	Order        string    `json:"out_trade_no"`
	Trade        string    `json:"transaction_id"`
	State        string    `json:"trade_state"`
	At           time.Time `json:"success_time"`
	Amount       struct {
		Total    int64
		Currency string
	}
}

func (c cashier) wxReceipt(o CommerceOrder, t wxTrade, notify bool) (receipt, error) {
	if t.Appid != c.App || t.Mchid != c.Merchant.Merchant || t.Order != compact(o.ID) {
		return receipt{}, ErrPayment
	}
	if !notify {
		switch t.State {
		case "NOTPAY", "USERPAYING":
			return receipt{Status: "pending"}, nil
		case "CLOSED", "REVOKED", "PAYERROR":
			return receipt{Status: "closed", Order: o.ID}, nil
		}
	}
	if t.State != "SUCCESS" || t.Amount.Currency != "CNY" {
		return receipt{}, ErrPayment
	}
	return receipt{Order: o.ID, Trade: t.Trade, Fen: t.Amount.Total, At: t.At, Status: "paid"}, nil
}

func (c cashier) wxQuery(ctx context.Context, o CommerceOrder) (receipt, error) {
	var out wxTrade
	path := "/v3/pay/transactions/out-trade-no/" + compact(o.ID) + "?mchid=" + c.Merchant.Merchant
	if err := c.wx(ctx, path, nil, &out); err != nil {
		return receipt{}, err
	}
	return c.wxReceipt(o, out, false)
}

func (c cashier) wxNotify(o CommerceOrder, h http.Header, b []byte) (receipt, error) {
	var event struct {
		Event    string `json:"event_type"`
		Resource struct {
			Algorithm, Nonce, Ciphertext string
			AAD                          string `json:"associated_data"`
		}
	}
	if !c.wxVerified(h, b) || json.Unmarshal(b, &event) != nil || event.Event != "TRANSACTION.SUCCESS" {
		return receipt{}, ErrPayment
	}
	r := event.Resource
	block, err := aes.NewCipher([]byte(c.apiKey))
	if err != nil {
		return receipt{}, ErrPayment
	}
	g, err := cipher.NewGCM(block)
	if err != nil || r.Algorithm != "AEAD_AES_256_GCM" || len(r.Nonce) != g.NonceSize() {
		return receipt{}, ErrPayment
	}
	data, err := base64.StdEncoding.DecodeString(r.Ciphertext)
	if err != nil {
		return receipt{}, ErrPayment
	}
	plain, err := g.Open(nil, []byte(r.Nonce), data, []byte(r.AAD))
	var t wxTrade
	if err != nil || json.Unmarshal(plain, &t) != nil {
		return receipt{}, ErrPayment
	}
	return c.wxReceipt(o, t, true)
}

func (c cashier) wxRefund(ctx context.Context, o CommerceOrder, f CommerceRefund,
	send bool) (bool, time.Time, error) {
	path := "/v3/refund/domestic/refunds"
	var in any
	if send {
		in = map[string]any{"transaction_id": *o.Trade, "out_refund_no": compact(f.ID), "reason": f.Reason,
			"amount": map[string]any{"currency": "CNY", "refund": o.AmountFen, "total": o.AmountFen}}
	} else {
		path += "/" + compact(f.ID)
	}
	var r struct {
		Trade  string `json:"transaction_id"`
		Order  string `json:"out_trade_no"`
		Refund string `json:"out_refund_no"`
		Status string
		At     time.Time `json:"success_time"`
		Amount struct {
			Total, Refund int64
			Currency      string
		}
	}
	if err := c.wx(ctx, path, in, &r); err != nil {
		return false, time.Time{}, err
	}
	if r.Trade != *o.Trade || r.Order != compact(o.ID) || r.Refund != compact(f.ID) ||
		r.Amount.Total != o.AmountFen ||
		r.Amount.Refund != o.AmountFen || r.Amount.Currency != "CNY" {
		return false, time.Time{}, ErrPayment
	}
	switch r.Status {
	case "SUCCESS":
		return true, r.At, nil
	case "CLOSED":
		return false, time.Time{}, nil
	default:
		return false, time.Time{}, ErrPayment
	}
}
