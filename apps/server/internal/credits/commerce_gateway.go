package credits

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"gorm.io/gorm"
)

const (
	wechat      = "wechat"
	alipay      = "alipay"
	paymentTime = "2006-01-02 15:04:05"
)

type Merchant struct {
	Enabled    bool   `json:"enabled"`
	App        string `json:"app"`
	Merchant   string `json:"merchant"`
	Serial     string `json:"serial"`
	PlatformID string `json:"platformId"`
	Sandbox    bool   `json:"sandbox"`
}

type PaymentGateway struct {
	Wechat Merchant `json:"wechat"`
	Alipay Merchant `json:"alipay"`
}

type MerchantKeys struct {
	Private string `json:"private"`
	Public  string `json:"public"`
	APIKey  string `json:"apiKey"`
}

type PaymentSecrets struct {
	Wechat MerchantKeys `json:"wechat"`
	Alipay MerchantKeys `json:"alipay"`
}

func (g PaymentGateway) merchant(channel string) Merchant {
	switch channel {
	case wechat:
		return g.Wechat
	case alipay:
		return g.Alipay
	}
	return Merchant{}
}

type cashier struct {
	Merchant
	channel string
	signing *rsa.PrivateKey
	verify  *rsa.PublicKey
	apiKey  string
}

var merchantID = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,64}$`)

func validGateway(g PaymentGateway, k PaymentSecrets) bool {
	for _, channel := range []string{wechat, alipay} {
		m := g.merchant(channel)
		keys := k.Wechat
		if channel == alipay {
			keys = k.Alipay
		}
		if m == (Merchant{}) && keys == (MerchantKeys{}) {
			continue
		}
		if _, err := newCashier(channel, m, keys); err != nil {
			return false
		}
	}
	return true
}

func keyDER(raw string) []byte {
	if b, _ := pem.Decode([]byte(raw)); b != nil {
		return b.Bytes
	}
	b, _ := base64.StdEncoding.DecodeString(strings.TrimSpace(raw))
	return b
}

func newCashier(channel string, m Merchant, k MerchantKeys) (cashier, error) {
	c := cashier{Merchant: m, channel: channel, apiKey: k.APIKey}
	if !merchantID.MatchString(m.App) || !merchantID.MatchString(m.Merchant) {
		return c, ErrInvalid
	}
	if channel == wechat && (m.Sandbox || !merchantID.MatchString(m.Serial) ||
		!merchantID.MatchString(m.PlatformID) || len(k.APIKey) != 32) {
		return c, ErrInvalid
	}
	if channel == alipay && (m.Serial != "" || m.PlatformID != "" || k.APIKey != "") {
		return c, ErrInvalid
	}
	priv := keyDER(k.Private)
	c.signing, _ = x509.ParsePKCS1PrivateKey(priv)
	if c.signing == nil {
		v, _ := x509.ParsePKCS8PrivateKey(priv)
		c.signing, _ = v.(*rsa.PrivateKey)
	}
	pub := keyDER(k.Public)
	v, _ := x509.ParsePKIXPublicKey(pub)
	c.verify, _ = v.(*rsa.PublicKey)
	if c.verify == nil {
		c.verify, _ = x509.ParsePKCS1PublicKey(pub)
	}
	if c.signing == nil || c.verify == nil || c.signing.Size() < 256 || c.verify.Size() < 256 {
		return c, ErrInvalid
	}
	return c, nil
}

func (s *Service) cashier(tx *gorm.DB, version int64, channel string) (cashier, error) {
	var cfg CommerceSettings
	if err := tx.First(&cfg, "version=?", version).Error; err != nil {
		return cashier{}, err
	}
	keys, err := s.secrets(cfg)
	if err != nil {
		return cashier{}, err
	}
	k := keys.Wechat
	if channel == alipay {
		k = keys.Alipay
	}
	return newCashier(channel, cfg.Policy.Gateway.merchant(channel), k)
}

func signPayment(key *rsa.PrivateKey, b []byte) (string, error) {
	h := sha256.Sum256(b)
	sig, err := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, h[:])
	return base64.StdEncoding.EncodeToString(sig), err
}

func verifyPayment(key *rsa.PublicKey, b []byte, sig string) bool {
	h := sha256.Sum256(b)
	raw, err := base64.StdEncoding.DecodeString(sig)
	return err == nil && rsa.VerifyPKCS1v15(key, crypto.SHA256, h[:], raw) == nil
}

func compact(id string) string { return strings.ReplaceAll(id, "-", "") }

func fen(raw string) int64 {
	whole, frac, _ := strings.Cut(raw, ".")
	if len(frac) > 2 || whole == "" || strings.Trim(whole+frac, "0123456789") != "" {
		return -1
	}
	v, err := strconv.ParseInt(whole+frac+strings.Repeat("0", 2-len(frac)), 10, 64)
	if err != nil {
		return -1
	}
	return v
}

var paymentHTTP = &http.Client{Timeout: 25 * time.Second, Transport: &http.Transport{},
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func paymentBody(req *http.Request, limit int64) ([]byte, http.Header, error) {
	b, h, status, err := paymentResponse(req, limit)
	if err != nil || status != 200 {
		return nil, nil, ErrPayment
	}
	return b, h, nil
}
func paymentResponse(req *http.Request, limit int64) ([]byte, http.Header, int, error) {
	resp, err := paymentHTTP.Do(req)
	if err != nil {
		return nil, nil, 0, ErrPayment
	}
	defer resp.Body.Close()
	b, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil || int64(len(b)) > limit {
		return nil, nil, 0, ErrPayment
	}
	return b, resp.Header, resp.StatusCode, nil
}

type Checkout struct {
	QR string `json:"qr"`
}

func (s *Service) Checkout(ctx context.Context, actor, wallet, id, origin string) (Checkout, error) {
	o, err := s.ownOrder(ctx, actor, wallet, id, false)
	if err != nil {
		return Checkout{}, err
	}
	u, err := url.Parse(origin)
	if err != nil || !o.ExpiresAt.After(time.Now()) || u.Scheme != "https" || u.Host == "" || o.Status != "pending" {
		return Checkout{}, ErrInvalid
	}
	tx := s.DB.WithContext(ctx)
	c, err := s.cashier(tx, o.Version, o.Channel)
	if err != nil {
		return Checkout{}, err
	}
	var saved struct {
		QR        []byte
		StartedAt *time.Time
	}
	if err = tx.Model(&o).Select("qr", "started_at").Take(&saved, "id=?", id).Error; err != nil {
		return Checkout{}, err
	}
	var out Checkout
	if saved.StartedAt != nil && time.Since(*saved.StartedAt) >= 30*time.Minute {
		return Checkout{}, ErrPayment
	}
	if len(saved.QR) > 0 {
		err = s.Models.OpenExecution("qr:"+id, saved.QR, &out)
		return out, err
	}
	if err = claimCheckout(tx, o); err != nil {
		return out, err
	}
	notify := origin + "/api/v1/payments/notify/" + id
	if o.Channel == wechat {
		out.QR, err = c.wxCreate(ctx, o, notify)
	} else {
		out.QR, err = c.aliCreate(ctx, o, notify)
	}
	if err != nil || out.QR == "" || len(out.QR) > 1024 {
		return Checkout{}, ErrPayment
	}
	data, err := s.Models.SealExecution("qr:"+id, out)
	if err != nil {
		return Checkout{}, err
	}
	res := tx.Model(&o).Where("status='pending' AND expires_at>clock_timestamp()").Update("qr", data)
	if res.Error != nil {
		return Checkout{}, res.Error
	}
	if res.RowsAffected != 1 {
		return Checkout{}, ErrPayment
	}
	return out, nil
}

func (s *Service) Notify(ctx context.Context, id string, h http.Header, b []byte) (string, error) {
	tx := s.DB.WithContext(ctx)
	o, err := findOrder(tx, id, false)
	if err != nil {
		return "", err
	}
	c, err := s.cashier(tx, o.Version, o.Channel)
	if err != nil {
		return "", err
	}
	var r receipt
	if o.Channel == wechat {
		r, err = c.wxNotify(o, h, b)
	} else {
		r, err = c.aliNotify(o, b)
	}
	if err != nil {
		return "", err
	}
	return o.Channel, s.recordPayment(ctx, id, r)
}

func (s *Service) QueryOrder(ctx context.Context, actor, wallet, id string, asAdmin bool) error {
	o, err := s.ownOrder(ctx, actor, wallet, id, asAdmin)
	if err != nil {
		return err
	}
	return s.syncOrder(ctx, o)
}

func (s *Service) syncOrder(ctx context.Context, o CommerceOrder) error {
	switch o.Status {
	case "received":
		return s.creditReceived(ctx, o.ID)
	case "refunding":
		return s.syncRefund(ctx, o)
	case "pending":
		return s.syncCheckout(ctx, o, false)
	default:
		return nil
	}
}

func (s *Service) syncRefund(ctx context.Context, o CommerceOrder) error {
	tx := s.DB.WithContext(ctx)
	var f CommerceRefund
	if err := tx.First(&f, "order_id=? AND status='pending'", o.ID).Error; err != nil {
		return err
	}
	c, err := s.cashier(tx, o.Version, o.Channel)
	if err != nil {
		return err
	}
	send := f.SentAt == nil
	if send {
		res := tx.Model(&f).Where("sent_at IS NULL AND status='pending'").Update("sent_at", gorm.Expr("now()"))
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected != 1 {
			return ErrPayment
		}
	}
	return s.applyRefund(ctx, o, f, c, send)
}
func (c cashier) refund(ctx context.Context, o CommerceOrder, f CommerceRefund, send bool) (bool, time.Time, error) {
	if o.Channel == wechat {
		return c.wxRefund(ctx, o, f, send)
	}
	return c.aliRefund(ctx, o, f, send)
}
func (s *Service) applyRefund(ctx context.Context, o CommerceOrder, f CommerceRefund, c cashier, send bool) error {
	success, at, err := c.refund(ctx, o, f, send)
	if err != nil {
		return err
	}
	if err = s.finishRefund(ctx, o.ID, f.ID, success, at); err != nil {
		return err
	}
	if !success {
		return ErrPayment
	}
	return nil
}

// Do not start an obsolete checkout after a price, availability or merchant change.
// Already submitted orders continue using their original merchant revision.
func claimCheckout(tx *gorm.DB, o CommerceOrder) error {
	return tx.Transaction(func(tx *gorm.DB) error {
		if err := lock(tx, "commerce:settings"); err != nil {
			return err
		}
		cfg, err := currentCommerce(tx)
		if err != nil {
			return err
		}
		if cfg.Version != o.Version {
			return ErrConflict
		}
		res := tx.Model(&o).Where("started_at IS NULL AND status='pending' AND expires_at>clock_timestamp()").
			Update("started_at", gorm.Expr("now()"))
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected != 1 {
			return ErrPayment
		}

		return nil
	})
}
