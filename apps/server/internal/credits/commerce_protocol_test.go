package credits

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha1"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storefront"
)

type paymentTransport func(*http.Request) (*http.Response, error)

func (f paymentTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func paymentJSON(v any) []byte { b, _ := json.Marshal(v); return b }

func wxHeaders(key *rsa.PrivateKey, b []byte) http.Header {
	stamp := strconv.FormatInt(time.Now().Unix(), 10)
	sig, _ := signPayment(key, []byte(stamp+"\nnonce\n"+string(b)+"\n"))
	h := http.Header{}
	h.Set("Wechatpay-Timestamp", stamp)
	h.Set("Wechatpay-Nonce", "nonce")
	h.Set("Wechatpay-Serial", "platform")
	h.Set("Wechatpay-Signature", sig)
	return h
}

func wxEvent(key string, t wxTrade) []byte {
	a, _ := aes.NewCipher([]byte(key))
	g, _ := cipher.NewGCM(a)
	nonce := "123456789012"
	b := g.Seal(nil, []byte(nonce), paymentJSON(t), []byte("transaction"))
	return paymentJSON(map[string]any{"event_type": "TRANSACTION.SUCCESS", "resource": map[string]string{
		"algorithm": "AEAD_AES_256_GCM", "associated_data": "transaction", "nonce": nonce,
		"ciphertext": base64.StdEncoding.EncodeToString(b)}})
}

func aliEvent(key *rsa.PrivateKey, o CommerceOrder, price string) []byte {
	v := url.Values{"app_id": {"app"}, "seller_id": {"merchant"}, "out_trade_no": {compact(o.ID)},
		"trade_no":     {"ali-1"},
		"trade_status": {"TRADE_SUCCESS"}, "total_amount": {price}, "gmt_payment": {"2026-05-01 12:00:00"}}
	sig, _ := signPayment(key, aliText(v))
	v.Set("sign", sig)
	v.Set("sign_type", "RSA2")
	return []byte(v.Encode())
}

func TestCommerceProtocol(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	u, e := url.Parse(dsn)
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	if e != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	ctx := context.Background()
	db, e := database.Open(ctx, dsn)
	must(e)
	defer db.Close()
	must(database.Migrate(ctx, db))
	ms, e := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{35}, 32)))
	must(e)
	s := Service{DB: db.ORM, Models: ms}
	actor := "commerce-admin"
	wallet := scope.PersonalID(actor)
	must(db.ORM.Create(&auth.User{ID: actor, Email: "merchant@example.test", Role: "admin", PasswordHash: "unused"}).
		Error)
	must(scope.EnsurePersonal(db.ORM, actor))
	key, e := rsa.GenerateKey(rand.Reader, 2048)
	must(e)
	pub, e := x509.MarshalPKIXPublicKey(&key.PublicKey)
	must(e)
	keys := MerchantKeys{Private: base64.StdEncoding.EncodeToString(x509.MarshalPKCS1PrivateKey(key)),
		Public: base64.StdEncoding.EncodeToString(pub)}
	merchant := Merchant{Enabled: true, App: "app", Merchant: "merchant"}
	product := Product{ID: newID(), Name: "试充", AmountFen: 125, CreditsMinor: 1234567, Enabled: true}
	in := CommerceInput{Policy: CommercePolicy{Enabled: true, Products: []Product{product},
		Gateway: PaymentGateway{Wechat: merchant, Alipay: merchant}},
		Secrets: PaymentSecrets{Wechat: keys, Alipay: keys}}
	in.Policy.Gateway.Wechat.Serial = "serial"
	in.Policy.Gateway.Wechat.PlatformID = "platform"
	in.Secrets.Wechat.APIKey = strings.Repeat("k", 32)
	cfg, e := s.SaveCommerce(ctx, actor, in)
	must(e)
	if bytes.Contains(paymentJSON(cfg), []byte(keys.Private)) || bytes.Contains(cfg.Sealed, []byte(keys.Private)) {
		t.Fatal("merchant secret disclosed")
	}
	place := func(channel string) CommerceOrder {
		input := OrderInput{Version: cfg.Version, ProductID: product.ID, RequestID: newID(), Channel: channel}
		o, e := s.CreateOrder(ctx, actor, wallet, input)
		must(e)
		again, e := s.CreateOrder(ctx, actor, wallet, input)
		must(e)
		if again.ID != o.ID {
			t.Fatal("duplicate checkout")
		}
		return o
	}
	wx, ali := place(wechat), place(alipay)
	stale := place(wechat)
	balance := func(av, res int64) {
		t.Helper()
		var a Account
		must(db.ORM.First(&a, "scope_id=?", wallet).Error)
		if a.Available != av || a.Reserved != res {
			t.Fatalf("got %d/%d want %d/%d", a.Available, a.Reserved, av, res)
		}
	}
	wxTradeData := wxTrade{Appid: "app", Mchid: "merchant", Trade: "wx-1", Order: compact(wx.ID), State: "SUCCESS",
		At: time.Now()}
	wxTradeData.Amount.Total = 125
	wxTradeData.Amount.Currency = "CNY"
	body := wxEvent(in.Secrets.Wechat.APIKey, wxTradeData)
	if _, err := s.Notify(ctx, wx.ID, http.Header{}, body); err == nil {
		t.Fatal("unsigned notification")
	}
	if _, err := s.Notify(ctx, ali.ID, nil, aliEvent(key, ali, "1.24")); err == nil {
		t.Fatal("wrong price")
	}
	old := paymentHTTP
	defer func() { paymentHTTP = old }()
	refund := RefundInput{RequestID: newID(), Reason: "验收"}
	calls := 0
	aliRefundID := newID()
	bill := []byte("商户订单号,微信订单号,交易状态,订单金额,申请退款金额\n" +
		compact(wx.ID) + ",wx-1,SUCCESS,1.25,0\n" + compact(wx.ID) + ",wx-1,REFUND,1.25,1.25")

	paymentHTTP = &http.Client{Transport: paymentTransport(func(r *http.Request) (*http.Response, error) {
		calls++
		var raw []byte
		var h http.Header
		switch r.URL.Path {
		case "/v3/bill/tradebill":
			sum := sha1.Sum(bill)
			raw = paymentJSON(map[string]string{"hash_type": "SHA1", "hash_value": hex.EncodeToString(sum[:]),
				"download_url": "https://api.mch.weixin.qq.com/v3/billdownload/file?token=fixture"})
		case "/v3/billdownload/file":
			raw = bill
		case "/v3/pay/transactions/native":
			raw = []byte(`{"code_url":"weixin://fixture"}`)
		case "/v3/pay/transactions/out-trade-no/" + compact(wx.ID):
			raw = paymentJSON(wxTradeData)
		case "/v3/refund/domestic/refunds":
			return nil, io.ErrUnexpectedEOF
		case "/v3/refund/domestic/refunds/" + compact(refund.RequestID):
			raw = paymentJSON(map[string]any{"transaction_id": "wx-1", "out_trade_no": compact(wx.ID),
				"out_refund_no": compact(refund.RequestID),
				"status":        "SUCCESS", "success_time": time.Now(),
				"amount": map[string]any{"total": 125, "refund": 125, "currency": "CNY"}})
		case "/gateway.do":
			if err := r.ParseForm(); err != nil {
				return nil, err
			}
			fields := r.PostForm
			sig := fields.Get("sign")
			fields.Del("sign")
			if !verifyPayment(&key.PublicKey, aliText(fields), sig) {
				return nil, ErrPayment
			}
			result := map[string]string{"code": "10000", "out_trade_no": compact(ali.ID),
				"qr_code": "https://qr.alipay.com/fixture"}
			method := fields.Get("method")
			switch method {
			case "alipay.trade.precreate":
			case "alipay.trade.refund":
				result["trade_no"] = "ali-1"
				result["refund_fee"] = "1.25"
			case "alipay.trade.fastpay.refund.query":
				result["trade_no"] = "ali-1"
				result["refund_amount"] = "1.25"
				result["refund_status"] = "REFUND_SUCCESS"
				result["out_request_no"] = compact(aliRefundID)
				result["gmt_refund_pay"] = "2026-05-02 12:00:00"
			default:
				return nil, ErrPayment
			}
			signed, _ := signPayment(key, paymentJSON(result))
			responseKey := strings.ReplaceAll(method, ".", "_") + "_response"
			raw = paymentJSON(map[string]any{responseKey: result, "sign": signed})
		default:
			return nil, ErrPayment
		}
		if r.URL.Host == "api.mch.weixin.qq.com" {
			h = wxHeaders(key, raw)
		}
		return &http.Response{StatusCode: 200, Header: h,
			Body: io.NopCloser(bytes.NewReader(raw))}, nil
	})}
	for _, o := range []CommerceOrder{wx, wx, ali} {
		_, e = s.Checkout(ctx, actor, wallet, o.ID, "https://example.test")
		must(e)
	}
	_, e = s.SaveCommerce(ctx, actor, CommerceInput{Version: cfg.Version, Clear: true})
	must(e)
	if _, e = s.Checkout(ctx, actor, wallet, stale.ID, "https://example.test"); !errors.Is(e, ErrConflict) {
		t.Fatal("obsolete unstarted checkout")
	}
	if calls != 2 {
		t.Fatal("checkout repeated")
	}
	must(s.QueryOrder(ctx, actor, wallet, wx.ID, false))
	var group sync.WaitGroup
	headers := wxHeaders(key, body)
	for range 4 {
		group.Add(1)
		go func() {
			defer group.Done()
			if _, err := s.Notify(ctx, wx.ID, headers, body); err != nil {
				t.Error(err)
			}
		}()
	}
	group.Wait()
	_, e = s.Notify(ctx, ali.ID, nil, aliEvent(key, ali, "1.25"))
	must(e)
	balance(2469134, 0)
	for range 2 {
		if !errors.Is(s.Refund(ctx, actor, wx.ID, refund), ErrPayment) {
			t.Fatal("unknown refund must stay frozen")
		}
	}
	if calls != 4 {
		t.Fatal("refund repeated")
	}
	balance(1234567, 1234567)
	must(s.QueryOrder(ctx, actor, wallet, wx.ID, false))
	balance(1234567, 0)
	_, e = s.Notify(ctx, wx.ID, headers, body)
	must(e)
	balance(1234567, 0)
	must(s.Refund(ctx, actor, ali.ID, RefundInput{RequestID: aliRefundID, Reason: "退款查询"}))
	balance(0, 0)
	day, _ := time.ParseInLocation(time.DateOnly, time.Now().In(chinaDay).Format(time.DateOnly), chinaDay)
	must(s.runBill(ctx, day, billAccount{Channel: wechat, Merchant: "merchant", Versions: []int64{cfg.Version}}, false))
	reports, e := s.Reports(ctx, actor, 0)
	must(e)
	if len(reports) != 1 || reports[0].Status != "matched" || reports[0].RefundedFen != 125 {
		t.Fatal("statement not reconciled")
	}
	testCommerceRecovery(t, s, actor, wallet, in, key)
}

func TestCommerceBill(t *testing.T) {
	wx, err := readBill([]byte("商户订单号,微信订单号,交易状态,订单金额\n`abc,`123,`SUCCESS,`1.25\n总交易单数\n1"), wechat)
	if err != nil || len(wx) != 1 || wx[0].Fen != 125 {
		t.Fatal("wechat bill")
	}
	ali, err := readBill([]byte("#明细\n商户订单号,支付宝交易号,业务类型,订单金额（元）\nabc,123,退款,-1.25"), alipay)
	if err != nil || len(ali) != 1 || ali[0].Kind != "refunded" {
		t.Fatal("alipay bill")
	}
	var report CommerceReport
	compareBill(&report, wx, append(wx, ali...))
	if report.Status != "different" || len(report.Differences) != 1 || report.PaidFen != 125 ||
		report.RefundedFen != 125 {
		t.Fatal("mismatch")
	}
}

func testCommerceRecovery(t *testing.T, s Service, actor, wallet string, in CommerceInput, key *rsa.PrivateKey) {
	ctx := context.Background()
	must := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	cfg, e := s.Commerce(ctx, actor)
	must(e)
	in.Version = cfg.Version
	p := &in.Policy.Products[0]
	p.ID, p.Stock, p.PerUser, p.Period = newID(), 1, 1, "day"
	cfg, e = s.SaveCommerce(ctx, actor, in)
	must(e)
	create := func() (CommerceOrder, error) {
		return s.CreateOrder(ctx, actor, wallet, OrderInput{Version: cfg.Version, ProductID: p.ID,
			RequestID: newID(), Channel: wechat})
	}
	both := make(chan CommerceOrder, 2)
	for range 2 {
		go func() {
			o, err := create()
			if err != nil && !errors.Is(err, ErrConflict) {
				t.Error(err)
			}
			both <- o
		}()
	}
	first, other := <-both, <-both
	if first.ID == "" {
		first, other = other, first
	}
	if first.ID == "" || other.ID != "" {
		t.Fatal("concurrent oversell")
	}
	shop, e := s.Storefront(ctx, actor, wallet)
	must(e)
	if len(shop.Products) != 0 {
		t.Fatal("stock visible")
	}
	must(s.DB.Model(&first).Update("expires_at", time.Now().Add(-time.Hour)).Error)
	if _, err := s.Checkout(ctx, actor, wallet, first.ID, "https://example.test"); err == nil {
		t.Fatal("expired checkout")
	}
	must(s.pollOrders(ctx))
	closed, e := findOrder(s.DB, first.ID, false)
	must(e)
	if closed.Status != "closed" {
		t.Fatal("unstarted order remains open")
	}
	o, e := create()
	must(e)
	fund := func(n int64) {
		must(s.DB.Transaction(func(tx *gorm.DB) error {
			_, err := postCommerce(tx, actor, wallet, newID(), "adjust", "fixture", n, 0)
			return err
		}))
	}
	fund(MaxAmount)
	r := receipt{Order: o.ID, Trade: "deferred", Status: "paid", Fen: o.AmountFen, At: time.Now()}
	if e = s.recordPayment(ctx, o.ID, r); e == nil {
		t.Fatal("overflow accepted")
	}
	o, e = findOrder(s.DB, o.ID, false)
	must(e)
	if o.Status != "received" || o.OperationID != nil || o.Trade == nil {
		t.Fatal("lost receipt")
	}
	fund(-MaxAmount)
	// Simultaneous recovery by the buyer, the operator and a duplicate notification.
	recovered := make(chan error, 3)
	go func() { recovered <- s.QueryOrder(ctx, actor, wallet, o.ID, false) }()
	go func() { recovered <- s.QueryOrder(ctx, actor, "", o.ID, true) }()
	go func() { recovered <- s.recordPayment(ctx, o.ID, r) }()
	for range 3 {
		must(<-recovered)
	}
	var a Account
	must(s.DB.First(&a, "scope_id=?", wallet).Error)
	if a.Available != p.CreditsMinor {
		t.Fatal("credit recovery replay")
	}
	cfg.Policy.Products[0].Stock = 0
	cfg.Policy.Products[0].PerUser = 0
	in.Policy = cfg.Policy
	in.Version = cfg.Version
	cfg, e = s.SaveCommerce(ctx, actor, in)
	must(e)
	pending, e := create()
	must(e)
	fund(MaxAmount - p.CreditsMinor)
	r = receipt{Order: pending.ID, Trade: "uncredited", Status: "paid", Fen: pending.AmountFen, At: time.Now()}
	if e = s.recordPayment(ctx, pending.ID, r); e == nil {
		t.Fatal("overflow accepted")
	}
	testUncreditedRefund(t, s, key, actor, pending)
	must(s.DB.First(&a, "scope_id=?", wallet).Error)
	if a.Available != MaxAmount || a.Reserved != 0 {
		t.Fatal("uncredited refund changed wallet")
	}
	fund(-MaxAmount)
	repair, e := create()
	must(e)
	testRepairAndClose(t, s, key, actor, wallet, repair)
}

func testUncreditedRefund(t *testing.T, s Service, key *rsa.PrivateKey, actor string, o CommerceOrder) {
	ctx := context.Background()
	must := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	in := RefundInput{RequestID: newID(), Reason: "商户核对", Uncredited: true}
	sent := 0
	paymentHTTP = &http.Client{Transport: paymentTransport(func(r *http.Request) (*http.Response, error) {
		status := 404
		raw := paymentJSON(map[string]string{"code": "RESOURCE_NOT_EXISTS"})
		if r.Method == "POST" {
			sent++
			if sent == 1 {
				return nil, io.ErrUnexpectedEOF
			}
			var b struct {
				ID string `json:"out_refund_no"`
			}
			if json.NewDecoder(r.Body).Decode(&b) != nil || b.ID != compact(in.RequestID) {
				t.Fatal("changed refund number")
			}
			status = 200
			raw = paymentJSON(map[string]any{"transaction_id": "uncredited", "out_trade_no": compact(o.ID),
				"out_refund_no": compact(in.RequestID), "status": "SUCCESS", "success_time": time.Now(),
				"amount": map[string]any{"total": o.AmountFen, "refund": o.AmountFen, "currency": "CNY"}})
		}
		return &http.Response{StatusCode: status, Header: wxHeaders(key, raw),
			Body: io.NopCloser(bytes.NewReader(raw))}, nil
	})}
	// Simulate stopping after the request commits, before delivery is claimed.
	must(s.DB.Transaction(func(tx *gorm.DB) error {
		current, err := findOrder(tx, o.ID, true)
		if err != nil {
			return err
		}
		if err = holdRefund(tx, current, actor, in, in.Reason); err != nil {
			return err
		}
		return tx.Model(&current).Update("status", "refunding").Error
	}))
	if !errors.Is(s.QueryOrder(ctx, actor, "", o.ID, true), ErrPayment) || sent != 1 {
		t.Fatal("unclaimed refund was not resumed exactly once")
	}
	if !errors.Is(s.QueryOrder(ctx, actor, "", o.ID, true), ErrPayment) || sent != 1 {
		t.Fatal("automatic refund replay")
	}
	rows, e := s.Orders(ctx, actor, "", true, 0, "refunding")
	must(e)
	if len(rows) != 1 || rows[0].RefundID == nil || *rows[0].RefundID != in.RequestID {
		t.Fatal("missing recovery reference")
	}
	must(s.DB.Model(&CommerceRefund{}).Where("id=?", in.RequestID).Update("sent_at", time.Now().Add(-time.Hour)).Error)
	must(s.RecoverRefund(ctx, actor, o.ID, RefundRecovery{RequestID: newID(), RefundID: in.RequestID,
		Evidence: "case-1"}))
	if sent != 2 {
		t.Fatal("same refund not resumed")
	}
	got, e := findOrder(s.DB, o.ID, false)
	must(e)
	must(s.Refund(ctx, actor, o.ID, in))
	if got.Status != "refunded" || got.OperationID != nil || sent != 2 {
		t.Fatal("uncredited refund")
	}
	history, e := s.PaymentHistory(ctx, actor, o.ID)
	must(e)
	if len(history) != 4 {
		t.Fatal("missing recovery history")
	}
	csv, e := s.ExportCommerce(ctx, actor, "refunds", "")
	must(e)
	if !strings.Contains(csv, in.RequestID) {
		t.Fatal("missing refund export")
	}
}

func testRepairAndClose(t *testing.T, s Service, key *rsa.PrivateKey, actor, wallet string, o CommerceOrder) {
	ctx := context.Background()
	must := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	tr := wxTrade{Appid: "app", Mchid: "merchant", Trade: "repair", Order: compact(o.ID),
		State: "SUCCESS", At: time.Now()}
	tr.Amount.Currency = "CNY"
	tr.Amount.Total = o.AmountFen
	paymentHTTP = &http.Client{Transport: paymentTransport(func(r *http.Request) (*http.Response, error) {
		raw := paymentJSON(tr)
		status := 200
		if strings.HasSuffix(r.URL.Path, "/close") {
			status = 204
			raw = nil
		}
		return &http.Response{StatusCode: status, Header: wxHeaders(key, raw),
			Body: io.NopCloser(bytes.NewReader(raw))}, nil
	})}
	day, _ := time.ParseInLocation(time.DateOnly, tr.At.In(chinaDay).Format(time.DateOnly), chinaDay)
	a := billAccount{Channel: wechat, Merchant: "merchant", Versions: []int64{o.Version}}
	report := CommerceReport{ID: newID(), Day: day.Format(time.DateOnly), Merchant: a.Merchant,
		Channel: a.Channel, Repairs: []string{}}
	must(s.repairBill(ctx, day, a, &report, []billLine{{compact(o.ID), "wrong", "paid", o.AmountFen}}))
	got, e := findOrder(s.DB, o.ID, false)
	must(e)
	if got.Status != "pending" {
		t.Fatal("unverified repair")
	}
	report = CommerceReport{ID: newID(), Day: day.Format(time.DateOnly), Merchant: a.Merchant,
		Channel: a.Channel, Repairs: []string{}}
	existing, e := localBill(s.DB, a, day)
	must(e)
	must(s.repairBill(ctx, day, a, &report, append(existing, billLine{compact(o.ID), tr.Trade, "paid", o.AmountFen})))
	if report.Status != "matched" || len(report.Repairs) != 1 {
		t.Fatal("verified repair failed")
	}
	report.Status = "different"
	report.Differences = []Difference{{Side: "provider", Reason: "missing",
		Line: billLine{"external", "foreign", "paid", 10}}}
	must(s.DB.Create(&report).Error)
	i := 0
	note := ReportNote{RequestID: newID(), Item: &i, Evidence: "case-2"}
	must(s.NoteReport(ctx, actor, report.ID, note))
	must(s.NoteReport(ctx, actor, report.ID, note))
	csv, e := s.ExportCommerce(ctx, actor, "differences", "")
	must(e)
	if strings.Count(csv, "case-2") != 1 {
		t.Fatal("review duplicate")
	}
	next, e := s.CreateOrder(ctx, actor, wallet, OrderInput{Version: o.Version, ProductID: o.ProductID,
		RequestID: newID(), Channel: wechat})
	must(e)
	tr.Order, tr.State = compact(next.ID), "NOTPAY"
	must(s.DB.Model(&next).Update("started_at", time.Now()).Error)
	must(s.CloseCheckout(ctx, actor, wallet, next.ID, false))
	got, e = findOrder(s.DB, next.ID, false)
	must(e)
	if got.Status != "closed" {
		t.Fatal("verified close")
	}
}

func TestCommerceAliMissingRecord(t *testing.T) {
	const refund = "alipay.trade.fastpay.refund.query"
	const payment = "alipay.trade.query"
	if aliBusinessError(refund, "ACQ.TRADE_NOT_EXIST") != ErrPayment ||
		aliBusinessError(payment, "ACQ.REFUND_NOT_EXIST") != ErrPayment ||
		aliBusinessError(refund, "ACQ.REFUND_NOT_EXIST") != errTradeMissing ||
		aliBusinessError(payment, "ACQ.TRADE_NOT_EXIST") != errTradeMissing {
		t.Fatal("missing payment and missing refund must stay distinct")
	}
}
