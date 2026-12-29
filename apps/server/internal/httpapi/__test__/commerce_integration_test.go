package httpapitest

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/httpapi"
	creditsapi "opengencanvas.local/server/internal/httpapi/credits"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storefront"
)

func TestPaymentsIntegration(t *testing.T) {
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
	accounts := auth.New(db.ORM, "https://example.test", nil)
	ms, e := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{77}, 32)))
	must(e)
	r := httpapi.New(nil, slog.New(slog.NewTextHandler(io.Discard, nil)), accounts)
	creditsapi.Register(r, accounts, ms, nil, nil)
	password := "Test fixture commerce password!"
	hash, e := auth.HashPassword(password)
	must(e)
	sessions := map[string]string{}
	for _, role := range []string{"admin", "user"} {
		user := auth.User{ID: "pay-" + role, Email: "pay-" + role + "@example.test", Role: role, PasswordHash: hash}
		must(db.ORM.Create(&user).Error)
		must(scope.EnsurePersonal(db.ORM, user.ID))
		_, session, err := accounts.Login(ctx, user.Email, password)
		must(err)
		sessions[role] = session
	}
	request := func(role, method, path string, in any, want int) []byte {
		t.Helper()
		b, err := json.Marshal(in)
		must(err)
		req := httptest.NewRequest(method, "/api/v1/"+path, bytes.NewReader(b))
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: sessions[role]})
		req.Header.Set("Origin", accounts.PublicURL)
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s %s got %d want %d", method, path, w.Code, want)
		}
		return w.Body.Bytes()
	}
	const admin = "admin/credits/commerce"
	const shop = "scopes/personal:pay-user/commerce"
	request("user", "GET", admin, nil, 403)
	request("user", "GET", shop, nil, 200)
	request("user", "POST", "credits/checkin", nil, 403)
	config := credits.CommerceInput{Policy: credits.CommercePolicy{SignupMinor: 1, CheckinMinor: 2}}
	request("admin", "PUT", admin, config, 200)
	request("admin", "PUT", admin, config, 409)
	created, _, e := accounts.CreateUser(ctx, "pay-admin", "new-pay@example.test")
	must(e)
	request("user", "POST", "credits/checkin", nil, 204)
	request("user", "POST", "credits/checkin", nil, 204)
	var codes []string
	must(json.Unmarshal(request("admin", "POST", admin+"/codes", credits.CodeIssue{CreditsMinor: 3, Count: 2}, 200),
		&codes))
	listed := request("admin", "GET", admin+"/codes", nil, 200)
	if bytes.Contains(listed, []byte(codes[0])) {
		t.Fatal("code disclosed")
	}
	var rows []credits.CommerceCode
	must(json.Unmarshal(listed, &rows))
	for _, row := range rows {
		if strings.HasSuffix(codes[1], row.Suffix) {
			request("admin", "POST", admin+"/codes/"+row.ID+"/disable", nil, 204)
		}
	}
	redeem := func(code string) map[string]string { return map[string]string{"code": code} }
	request("user", "POST", shop+"/redeem", redeem(codes[1]), 400)
	request("user", "POST", shop+"/redeem", redeem(codes[0]), 204)
	request("user", "POST", shop+"/redeem", redeem(codes[0]), 204)
	var receipt credits.RedemptionReceipt
	must(json.Unmarshal(request("user", "POST", shop+"/redeem?receipt=1", redeem(codes[0]), 200), &receipt))
	if !receipt.Replayed || receipt.CreditsMinor != 3 || receipt.Available != 5 {
		t.Fatal("wrong redemption", receipt)
	}
	request("admin", "POST", "scopes/personal:pay-admin/commerce/redeem", redeem(codes[0]), 400)
	request("user", "GET", admin+"/batches", nil, 403)
	request("user", "GET", admin+"/export?kind=orders", nil, 403)
	request("admin", "GET", admin+"/export?kind=orders", nil, 200)
	request("admin", "GET", admin+"/export?kind=reports", nil, 200)
	var batches []credits.CodeBatch
	must(json.Unmarshal(request("admin", "GET", admin+"/batches", nil, 200), &batches))
	if len(batches) != 1 || batches[0].Used != 1 || batches[0].Disabled != 1 {
		t.Fatal("batch counts")
	}
	used := request("admin", "GET", admin+"/codes?batch="+batches[0].ID+"&status=used", nil, 200)
	if !bytes.Contains(used, []byte("pay-user")) || bytes.Contains(used, []byte(codes[0])) {
		t.Fatal("redemption details")
	}
	must(json.Unmarshal(request("admin", "POST", admin+"/codes",
		credits.CodeIssue{CreditsMinor: 1, Count: 3}, 200), &codes))
	must(json.Unmarshal(request("admin", "GET", admin+"/batches", nil, 200), &batches))
	path := admin + "/batches/" + batches[0].ID + "/disable"
	request("user", "POST", path, nil, 403)
	request("admin", "POST", path, nil, 204)
	request("admin", "POST", path, nil, 409)
	for _, code := range codes {
		request("user", "POST", shop+"/redeem", redeem(code), 400)
	}
	request("user", "POST", "payments/notify/fake", nil, 400)
	for actor, want := range map[string]int64{"pay-user": 5, created.ID: 1} {
		var a credits.Account
		must(db.ORM.First(&a, "scope_id=?", scope.PersonalID(actor)).Error)
		if a.Available != want || a.Reserved != 0 {
			t.Fatalf("unexpected balance %+v", a)
		}
	}
}
