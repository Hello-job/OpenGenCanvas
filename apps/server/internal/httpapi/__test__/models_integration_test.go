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
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi"
	gatewayapi "opengencanvas.local/server/internal/httpapi/gateway"
	modelsapi "opengencanvas.local/server/internal/httpapi/models"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/newapi"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

func registerModelRoutes(r *gin.Engine, accounts *auth.Service, s *storefront.Service, stores ...*storage.Store) {
	gatewayapi.RegisterDirectory(r, accounts, s.Directory, s)
	modelsapi.Register(r, accounts, s, stores...)
}

func TestModelsIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL is required")
	}
	parsed, e := url.Parse(dsn)
	if e != nil || !strings.HasPrefix(parsed.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated test database required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	db, e := database.Open(ctx, dsn)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	if e = database.Migrate(ctx, db); e != nil {
		t.Fatal(e)
	}
	password := "Models fixture password!"
	hash, _ := auth.HashPassword(password)
	for _, role := range []string{"admin", "user"} {
		if e := db.ORM.Create(&auth.User{ID: "models-test-" + role, Email: "models-" + role + "@example.com", PasswordHash: hash, Role: role}).Error; e != nil {
			t.Fatal(e)
		}
	}
	defer db.ORM.Where("id IN ?", []string{"models-test-admin", "models-test-user"}).Delete(&auth.User{})
	defer func() {
		db.ORM.Where("1=1").Delete(&models.Published{})
		db.ORM.Unscoped().Where("1=1").Delete(&models.Connection{})
	}()
	accounts := auth.New(db.ORM, "http://127.0.0.1:3030", nil)
	_, admin, _ := accounts.Login(ctx, "models-admin@example.com", password)
	_, user, _ := accounts.Login(ctx, "models-user@example.com", password)
	key := base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{7}, 32))
	service, _ := storefront.New(db.ORM, key)
	var logs bytes.Buffer
	r := httpapi.New(func(context.Context) error { return nil }, slog.New(slog.NewTextHandler(&logs, nil)), accounts)
	store, e := storage.NewLocal(t.TempDir())
	mustProvider(t, e)
	registerModelRoutes(r, accounts, service, store)
	request := func(method, path string, body any, token string, csrf bool, want int) *httptest.ResponseRecorder {
		t.Helper()
		raw, _ := json.Marshal(body)
		req := httptest.NewRequest(method, path, bytes.NewReader(raw))
		if token != "" {
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: token})
		}
		if csrf {
			req.Header.Set("Origin", accounts.PublicURL)
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("X-OpenGenCanvas-Request", "1")
		}
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s %s got %d want %d: %s", method, path, w.Code, want, w.Body.String())
		}
		return w
	}
	upstream := &apimart.Client{HTTP: &http.Client{}}
	gatewayapi.Register(r, accounts, service.Directory, upstream)
	t.Run("gateway directory and estimate access", func(t *testing.T) {
		const private = "unit-relay-token"
		fake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Header.Get("Authorization") != "Bearer "+private {
				w.WriteHeader(401)
				return
			}
			switch {
			case r.Method == "GET" && r.URL.Path == "/v1/models":
				_, _ = w.Write([]byte(`{"object":"list","data":[{"id":"vidu","key":"private-field"}]}`))
			case r.Method == "POST" && r.URL.Path == "/v1/tasks/vidu/quote":
				_, _ = w.Write([]byte(`{"estimated_quota":125000,"quota_per_unit":500000}`))
			default:
				w.WriteHeader(404)
			}
		}))
		defer fake.Close()
		gateway, err := newapi.New(fake.URL, private)
		if err != nil {
			t.Fatal(err)
		}
		if err := service.BootstrapChannel(ctx, gateway, private); err != nil {
			t.Fatal(err)
		}
		pathToChannel := "/api/v1/admin/connections/" + models.GatewayConnectionID
		edit := map[string]any{"provider": "openai-compatible", "name": "Local relay", "enabled": true,
			"baseUrl": gateway.ChatBaseURL(), "apiKey": "", "version": 1}
		request("PUT", pathToChannel, edit, user, true, 403)
		request("PUT", pathToChannel, edit, admin, true, 200)
		request("PUT", pathToChannel, edit, admin, true, 409)
		if err := service.BootstrapChannel(ctx, gateway, "different-environment-token"); err != nil {
			t.Fatal(err)
		}
		runtime, err := service.RuntimeConnection(ctx, models.GatewayConnectionID)
		if err != nil || runtime.APIKey != private {
			t.Fatal("bootstrap overwrote saved channel")
		}
		edit["version"] = 2
		edit["baseUrl"] = "https://second.example/v1"
		request("PUT", pathToChannel, edit, admin, true, 400)
		request("GET", "/api/v1/admin/model-gateway/models", nil, admin, false, 404)
		request("POST", "/api/v1/admin/model-gateway/tasks/vidu/estimate",
			map[string]string{"model": "vidu"}, admin, true, 404)
		path := pathToChannel
		request("POST", path+"/discover", nil, "", true, 401)
		request("POST", path+"/discover", nil, user, true, 403)
		resp := request("POST", path+"/discover", nil, admin, true, 200).Body.String()
		if strings.Contains(resp, "private") || !strings.Contains(resp, `"vidu"`) {
			t.Fatal(resp)
		}
		body := map[string]string{"model": "vidu"}
		endpoint := path + "/tasks/vidu/estimate"
		request("POST", endpoint, body, admin, false, 403)
		request("POST", endpoint, body, user, true, 403)
		request("POST", endpoint, map[string]string{}, admin, true, 400)
		request("POST", path+"/tasks/other/estimate", body, admin, true, 502)
		estimate := request("POST", endpoint, body, admin, true, 200)
		if !strings.Contains(estimate.Body.String(), `"estimatedQuota":125000`) {
			t.Fatal("invalid quote")
		}
		if err := db.ORM.Unscoped().Delete(&models.Connection{}, "id=?", models.GatewayConnectionID).Error; err != nil {
			t.Fatal(err)
		}
	})
	t.Run("independent channel directories", func(t *testing.T) {
		transport := imageTransport(func(r *http.Request) (*http.Response, error) {
			if r.URL.Path == "/v1beta/models" {
				if r.Method != "GET" || r.Header.Get("x-goog-api-key") != "test-"+r.URL.Host ||
					r.Header.Get("Authorization") != "" || strings.Contains(r.URL.String(), "test-") {
					t.Fatal("invalid Gemini directory authentication")
				}
				raw := `{"models":[{"name":"models/gemini-a","displayName":"Native A",` +
					`"supportedGenerationMethods":["generateContent"]}],"nextPageToken":"two+pages"}`
				if r.URL.Query().Get("pageToken") == "two+pages" {
					raw = `{"models":[{"name":"models/gemini-b"}]}`
				}
				return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(raw))}, nil
			}
			if r.Method != "GET" || r.URL.Path != "/v1/models" ||
				r.Header.Get("Authorization") != "Bearer test-"+r.URL.Host {
				t.Fatal("wrong channel credentials or URL")
			}
			raw := `{"data":[{"id":"Model-A","display_name":"模型 A","model_type":"video",` +
				`"supported_endpoint_types":["video"],"default_parameters":{"duration_seconds":5},` +
				`"options":{"resolution":["720p",{"value":"1080p","label":"HD"}]},` +
				`"parameters":{"input_schema":{"properties":{"aspect_ratio":` +
				`{"default":"16:9","enum":["16:9","9:16"]}}}},` +
				`"key":"test-` + r.URL.Host + `"},{"id":"Model-A"}]}`
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(raw))}, nil
		})
		upstream.HTTP.Transport = transport
		for host, protocol := range map[string]string{
			"own.example": "openai-compatible", "partner.example": "openai-compatible", "media.example": "apimart",
		} {
			connectionsPath := "/api/v1/admin/connections"
			body := map[string]any{"name": host, "provider": protocol,
				"baseUrl": "https://" + host + "/v1", "apiKey": "test-" + host, "enabled": true}
			var row models.Connection
			response := request("POST", connectionsPath, body, admin, true, 200)
			if err := json.Unmarshal(response.Body.Bytes(), &row); err != nil {
				t.Fatal(err)
			}
			path := "/api/v1/admin/connections/" + row.ID + "/discover"
			request("POST", path, nil, user, true, 403)
			request("POST", path, nil, admin, false, 403)
			assertRichDirectory(t, request("POST", path, nil, admin, true, 200).Body.String(), host)
			if protocol == "openai-compatible" {
				response := request("POST", path+"?protocol=gemini", nil, admin, true, 200).Body.String()
				if !strings.Contains(response, `"models":["gemini-a","gemini-b"]`) ||
					!strings.Contains(response, `"supportedEndpointTypes":["generateContent"]`) {
					t.Fatal("Gemini pagination or metadata missing", response)
				}
			} else {
				request("POST", path+"?protocol=gemini", nil, admin, true, 400)
			}
			body["baseUrl"] = "https://new.example/v1"
			body["apiKey"] = ""
			body["version"] = row.Version
			request("PUT", connectionsPath+"/"+row.ID, body, admin, true, 400)
			if err := db.ORM.Unscoped().Delete(&models.Connection{}, "id = ?", row.ID).Error; err != nil {
				t.Fatal(err)
			}
		}
	})
	t.Run("correct media type alongside a misclassified draft", func(t *testing.T) {
		var conn models.Connection
		connection := map[string]any{
			"name": "Mixed directory", "provider": "openai-compatible",
			"baseUrl": "https://mixed.example.test/v1", "apiKey": "fixture", "enabled": true,
		}
		decodeBillingResponse(t,
			request("POST", "/api/v1/admin/connections", connection, admin, true, 200), &conn,
		)

		upstream, disabled := "gpt-image-2.6-flare", false
		chat := models.ModelInput{
			ConnectionID: conn.ID, TemplateID: models.ChatTemplateID, Name: upstream,
			Enabled: &disabled, UpstreamModel: &upstream,
		}
		var original models.Published
		decodeBillingResponse(t, request("POST", "/api/v1/admin/models", chat, admin, true, 200), &original)

		image := models.ModelInput{
			ConnectionID: conn.ID, TemplateID: "custom:image", Name: upstream,
			Enabled: &disabled,
			CustomMedia: &models.CustomMedia{
				Protocol: "manifest", UpstreamModel: upstream, Source: "Fixture image API", PromptLimit: 4000,
				Parameters: []models.CustomMediaParameter{},
				Manifest: &models.Manifest{
					Version: 1, SubmitPath: "/images/generations", ModelField: "model",
					PromptField: "prompt", ResultPath: "data.0.url",
				},
			},
		}
		const path = "/api/v1/admin/models"
		request("POST", path, image, user, true, 403)
		var corrected models.Published
		decodeBillingResponse(t, request("POST", path, image, admin, true, 200), &corrected)
		var listed struct{ Models []models.Published }
		decodeBillingResponse(t, request("GET", path, nil, admin, false, 200), &listed)
		if len(listed.Models) != 2 || corrected.ID == original.ID ||
			listed.Models[0].ID != original.ID || listed.Models[1].ID != corrected.ID ||
			corrected.Enabled || corrected.BoundTemplate == nil || corrected.BoundTemplate.Kind != "image" {
			t.Fatal("corrected draft did not persist as a separate disabled image model")
		}
		request("POST", path, image, admin, true, 409)
		var stored models.Published
		mustProvider(t, db.ORM.First(&stored, "id = ?", original.ID).Error)
		if stored.TemplateID != models.ChatTemplateID || stored.Version != original.Version || stored.Enabled {
			t.Fatal("creating an image draft changed the original chat binding")
		}
		// Keep the subsequent directory and model tests independent of this fixture.
		mustProvider(t, db.ORM.Where("connection_id = ?", conn.ID).Delete(&models.Published{}).Error)
		mustProvider(t, db.ORM.Unscoped().Delete(&models.Connection{}, "id = ?", conn.ID).Error)
	})
	readPublic := func() []models.PublicModel {
		t.Helper()
		var body struct {
			Models []models.PublicModel `json:"models"`
		}
		w := request("GET", "/api/v1/models", nil, user, false, 200)
		json.Unmarshal(w.Body.Bytes(), &body)
		for _, s := range []string{"upstreamModel", "baseUrl", "encrypted", "connectionId", "provider", "private-api-key"} {
			if strings.Contains(w.Body.String(), s) {
				t.Fatal("private data in public catalog")
			}
		}
		return body.Models
	}
	request("GET", "/api/v1/models", nil, "", false, 401)
	for _, path := range []string{"/api/v1/admin/model-catalog", "/api/v1/admin/connections", "/api/v1/admin/models"} {
		request("GET", path, nil, user, false, 403)
	}
	body := map[string]any{"name": "APIMart test", "provider": "apimart", "apiKey": "private-api-key", "enabled": true, "version": 0}
	request("POST", "/api/v1/admin/connections", body, admin, false, 403)
	request("POST", "/api/v1/admin/connections", body, user, true, 403)
	request("POST", "/api/v1/admin/connections", body, admin, true, 400)
	body["baseUrl"] = "https://relay.example.com/v1"
	var connection models.Connection
	response := request("POST", "/api/v1/admin/connections", body, admin, true, 200)
	json.Unmarshal(response.Body.Bytes(), &connection)
	if !connection.HasKey || strings.Contains(response.Body.String(), "private-api-key") || strings.Contains(response.Body.String(), "EncryptedKey") {
		t.Fatal("unsafe connection response")
	}
	var stored models.Connection
	db.ORM.First(&stored, "id = ?", connection.ID)
	if bytes.Contains(stored.EncryptedKey, []byte("private-api-key")) {
		t.Fatal("plaintext in DB")
	}
	original := append([]byte(nil), stored.EncryptedKey...)
	body["version"] = connection.Version
	body["apiKey"] = ""
	body["name"] = "Renamed connection"
	json.Unmarshal(request("PUT", "/api/v1/admin/connections/"+connection.ID, body, admin, true, 200).Body.Bytes(), &connection)
	db.ORM.First(&stored, "id = ?", connection.ID)
	if !bytes.Equal(original, stored.EncryptedKey) {
		t.Fatal("blank credential replaced secret")
	}
	request("PUT", "/api/v1/admin/connections/"+connection.ID, body, admin, true, 409)
	if len(readPublic()) != 0 {
		t.Fatal("unpublished template exposed")
	}
	listModel := func(id string) {
		listFixture(t, &credits.Service{DB: db.ORM, Models: service}, "models-test-admin", id, 0)
	}
	makeModel := func(template, name string) models.Published {
		t.Helper()
		var m models.Published
		json.Unmarshal(request("POST", "/api/v1/admin/models", map[string]any{"connectionId": connection.ID, "templateId": template, "name": name, "enabled": true}, admin, true, 200).Body.Bytes(), &m)
		listModel(m.ID)
		return m
	}
	a := makeModel("apimart:seedream-4.5", "Image first")
	b := makeModel("apimart:nano-banana-pro", "Image second")
	request("POST", "/api/v1/admin/models", map[string]any{"connectionId": connection.ID, "templateId": "volcengine:seedream-4.5", "enabled": true}, admin, true, 400)
	request("POST", "/api/v1/admin/models", map[string]any{"connectionId": connection.ID, "templateId": "unknown", "enabled": true}, admin, true, 400)
	request("POST", "/api/v1/admin/models", map[string]any{"connectionId": connection.ID, "templateId": a.TemplateID, "enabled": true}, admin, true, 409)
	if rows := readPublic(); len(rows) != 2 || rows[0].ID != a.ID {
		t.Fatal("published list mismatch")
	}
	order := map[string]any{"items": []models.OrderItem{{ID: b.ID, Version: b.Version}, {ID: a.ID, Version: a.Version}}}
	request("PUT", "/api/v1/admin/model-order", order, admin, true, 204)
	request("PUT", "/api/v1/admin/model-order", order, admin, true, 409)
	if rows := readPublic(); rows[0].ID != b.ID {
		t.Fatal("order not updated")
	}
	// A late version conflict must roll back earlier updates in the same reorder.
	request("PUT", "/api/v1/admin/model-order", map[string]any{"items": []models.OrderItem{{ID: a.ID, Version: 2}, {ID: b.ID, Version: 1}}}, admin, true, 409)
	if rows := readPublic(); rows[0].ID != b.ID {
		t.Fatal("partial reorder committed")
	}
	request("PUT", "/api/v1/admin/models/"+b.ID, map[string]any{"connectionId": connection.ID, "templateId": b.TemplateID, "name": "Renamed image", "enabled": false, "version": 2}, admin, true, 200)
	if rows := readPublic(); len(rows) != 1 || rows[0].ID != a.ID {
		t.Fatal("disabled model exposed")
	}
	body["enabled"] = false
	body["version"] = connection.Version
	json.Unmarshal(request("PUT", "/api/v1/admin/connections/"+connection.ID, body, admin, true, 200).Body.Bytes(), &connection)
	if len(readPublic()) != 0 {
		t.Fatal("disabled connection exposed")
	}
	body["enabled"] = true
	body["version"] = connection.Version
	request("PUT", "/api/v1/admin/connections/"+connection.ID, body, admin, true, 200)
	if len(readPublic()) != 1 {
		t.Fatal("connection state did not persist")
	}
	other, _ := storefront.New(db.ORM, key)
	if rows, e := other.Public(ctx); e != nil || len(rows) != 1 {
		t.Fatal("new service cannot recover persisted configuration")
	}
	wrong, _ := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{8}, 32)))
	if _, e := wrong.Public(ctx); e == nil {
		t.Fatal("wrong encryption key accepted")
	}
	body["provider"] = "volcengine"
	body["name"] = "Ark"
	body["apiKey"] = "private-api-key"
	body["version"] = 0
	var ark models.Connection
	json.Unmarshal(request("POST", "/api/v1/admin/connections", body, admin, true, 200).Body.Bytes(), &ark)
	arkInput := models.ModelInput{
		ConnectionID: ark.ID,
		TemplateID:   "volcengine:seedream-4.5",
		Enabled:      imagePtr(true),
	}
	request("POST", "/api/v1/admin/models", arkInput, admin, true, 400)
	arkInput.Enabled = imagePtr(false)
	var pending models.Published
	json.Unmarshal(request("POST", "/api/v1/admin/models", arkInput, admin, true, 200).Body.Bytes(), &pending)
	arkInput.Version, arkInput.Enabled = pending.Version, imagePtr(true)
	request("PUT", "/api/v1/admin/models/"+pending.ID, arkInput, admin, true, 400)
	if pending.Enabled || len(readPublic()) != 1 {
		t.Fatal("unadapted Ark model was published")
	}
	if strings.Contains(logs.String(), "private-api-key") {
		t.Fatal("credential logged")
	}
	t.Run("one channel directory for chat and media", func(t *testing.T) {
		body := request("GET", "/api/v1/admin/model-catalog", nil, admin, false, 200).Body.String()
		if !strings.Contains(body, `"id":"minimax"`) || !strings.Contains(body, `"id":"openai"`) ||
			!strings.Contains(body, `"id":"gpt-5.4"`) || strings.Contains(body, "private-api-key") {
			t.Fatal("missing channel presets or exposed credentials")
		}
	})
	t.Run("advanced settings are private and validated", func(t *testing.T) {
		body := map[string]any{"name": "Advanced", "provider": "apimart", "baseUrl": "https://gateway.example.com/v1", "apiKey": "advanced-private-key", "enabled": true, "version": 0, "requestTimeoutSeconds": 90, "concurrencyLimit": 3, "headers": []map[string]string{{"name": "X-Private-Token", "value": "header-private-secret"}}}
		var c models.Connection
		w := request("POST", "/api/v1/admin/connections", body, admin, true, 200)
		json.Unmarshal(w.Body.Bytes(), &c)
		if strings.Contains(w.Body.String(), "header-private-secret") || len(c.Headers) != 1 || !c.Headers[0].Configured {
			t.Fatal("header leaked or status missing")
		}
		var row models.Connection
		db.ORM.First(&row, "id = ?", c.ID)
		if bytes.Contains(row.EncryptedHeaders, []byte("header-private-secret")) {
			t.Fatal("header stored plaintext")
		}
		body["version"] = c.Version
		body["apiKey"] = ""
		body["headers"] = []map[string]string{{"name": "x-private-token", "value": ""}}
		json.Unmarshal(request("PUT", "/api/v1/admin/connections/"+c.ID, body, admin, true, 200).Body.Bytes(), &c)
		runtime, e := service.RuntimeConnection(ctx, c.ID)
		if e != nil || runtime.Headers["x-private-token"] != "header-private-secret" || runtime.RequestTimeoutSeconds != 90 || runtime.ConcurrencyLimit != 3 {
			t.Fatal("runtime settings not persisted")
		}
		body["version"] = c.Version
		body["headers"] = []map[string]string{{"name": "Authorization", "value": "invalid"}}
		request("PUT", "/api/v1/admin/connections/"+c.ID, body, admin, true, 400)
		body["headers"] = []map[string]string{}
		body["concurrencyLimit"] = 99
		request("PUT", "/api/v1/admin/connections/"+c.ID, body, admin, true, 400)
		var published models.Published
		input := map[string]any{"connectionId": c.ID, "templateId": "apimart:seedream-4.5", "enabled": true, "overrides": map[string]any{"resolution": map[string]any{"allowed": []string{"4K"}, "default": "4K"}}}
		json.Unmarshal(request("POST", "/api/v1/admin/models", input, admin, true, 200).Body.Bytes(), &published)
		listModel(published.ID)
		found := false
		for _, m := range readPublic() {
			if m.ID == published.ID {
				found = true
				if len(m.Fields[0].Options) != 1 || m.Fields[0].Default != "4K" || m.Revision == "apimart-2026-10-22" {
					t.Fatal("effective capabilities not published")
				}
			}
		}
		if !found {
			t.Fatal("configured model absent")
		}
		input["version"] = published.Version
		input["overrides"] = map[string]any{"resolution": map[string]any{"allowed": []string{"8K"}, "default": "8K"}}
		request("PUT", "/api/v1/admin/models/"+published.ID, input, admin, true, 400)
		input["overrides"] = map[string]any{}
		request("PUT", "/api/v1/admin/models/"+published.ID, input, admin, true, 200)
		reset, e := service.ChannelDefinition(ctx, published.ID)
		mustProvider(t, e)
		if len(reset.Fields[0].Options) != 2 {
			t.Fatal("template reset failed")
		}
		for _, m := range readPublic() {
			if m.ID == published.ID {
				t.Fatal("stale price still visible after template change")
			}
		}
		if strings.Contains(logs.String(), "header-private-secret") {
			t.Fatal("header logged")
		}
	})
	t.Run("OpenAI compatible configuration stays isolated from media execution", func(t *testing.T) {
		before := readPublic()
		beforeJSON, _ := json.Marshal(before)
		var jobsBefore, jobsAfter int64
		db.ORM.Table("river_job").Count(&jobsBefore)
		input := map[string]any{"name": "Chat gateway", "provider": "openai-compatible", "baseUrl": "https://chat.example.com/v1/", "apiKey": "chat-private-key", "enabled": true, "version": 0,
			"headers": []map[string]string{{"name": "X-Private-Token", "value": "chat-private-header"}}}
		for _, address := range []string{"", "http://chat.example.com/v1", "https://127.0.0.1/v1", "https://chat.example.com/v1/chat/completions", "https://chat.example.com/v1?key=secret"} {
			input["baseUrl"] = address
			request("POST", "/api/v1/admin/connections", input, admin, true, 400)
		}
		input["baseUrl"] = "https://chat.example.com/v1/"
		request("POST", "/api/v1/admin/connections", input, user, true, 403)
		var c models.Connection
		json.Unmarshal(request("POST", "/api/v1/admin/connections", input, admin, true, 200).Body.Bytes(), &c)
		if c.BaseURL != "https://chat.example.com/v1" || !c.HasKey {
			t.Fatal("compatible connection not normalized")
		}
		var encrypted models.Connection
		if e := db.ORM.First(&encrypted, "id = ?", c.ID).Error; e != nil {
			t.Fatal(e)
		}
		if bytes.Contains(encrypted.EncryptedKey, []byte("chat-private-key")) || bytes.Contains(encrypted.EncryptedHeaders, []byte("chat-private-header")) {
			t.Fatal("chat credentials stored in plaintext")
		}
		input["version"] = c.Version
		input["apiKey"] = ""
		input["headers"] = []map[string]string{{"name": "x-private-token", "value": ""}}
		json.Unmarshal(request("PUT", "/api/v1/admin/connections/"+c.ID, input, admin, true, 200).Body.Bytes(), &c)
		request("PUT", "/api/v1/admin/connections/"+c.ID, input, admin, true, 409)
		runtime, e := service.RuntimeConnection(ctx, c.ID)
		if e != nil || runtime.APIKey != "chat-private-key" || runtime.Headers["x-private-token"] != "chat-private-header" {
			t.Fatal("blank chat credentials were not preserved")
		}
		modelInput := map[string]any{"name": "Chat A", "connectionId": c.ID, "templateId": models.ChatTemplateID, "enabled": false, "upstreamModel": "vendor/model-a:latest"}
		request("POST", "/api/v1/admin/models", modelInput, user, true, 403)
		request("POST", "/api/v1/admin/models", modelInput, admin, false, 403)
		var chat models.Published
		json.Unmarshal(request("POST", "/api/v1/admin/models", modelInput, admin, true, 200).Body.Bytes(), &chat)
		if chat.ChatConfig == nil || chat.ChatConfig.CompatibilityProfile != "generic-chat-v1" || chat.ChatConfig.ReasoningEffort != "provider-default" || chat.ChatConfig.ContextWindow != nil {
			t.Fatal("chat draft defaults were not persisted")
		}
		duplicateResponse := request("POST", "/api/v1/admin/models", modelInput, admin, true, 409)
		if !strings.Contains(duplicateResponse.Body.String(), "model_binding_exists") {
			t.Fatal("duplicate binding reported as a stale configuration")
		}
		modelInput["upstreamModel"] = "vendor/model-b"
		var second models.Published
		json.Unmarshal(request("POST", "/api/v1/admin/models", modelInput, admin, true, 200).Body.Bytes(), &second)
		if second.ID == chat.ID {
			t.Fatal("different chat models share a published ID")
		}
		modelInput["upstreamModel"] = "bad model"
		request("POST", "/api/v1/admin/models", modelInput, admin, true, 400)
		modelInput["templateId"] = a.TemplateID
		request("POST", "/api/v1/admin/models", modelInput, admin, true, 400)
		modelInput["templateId"] = models.ChatTemplateID
		modelInput["upstreamModel"] = *chat.UpstreamModel
		modelInput["version"] = chat.Version
		modelInput["enabled"] = true
		request("PUT", "/api/v1/admin/models/"+chat.ID, modelInput, admin, true, 400)
		configuration := map[string]any{"compatibilityProfile": "openai-chat-v1", "maxTokensField": "max_completion_tokens", "includeUsage": true,
			"contextWindow": 32768, "maxOutputTokens": 4096, "capabilitySource": "Fixture documented limits", "allowedReasoningEfforts": []string{"low", "high"}, "reasoningEffort": "high"}
		modelInput["chatConfig"] = configuration
		configuration["maxOutputTokens"] = 32769
		request("PUT", "/api/v1/admin/models/"+chat.ID, modelInput, admin, true, 400)
		configuration["maxOutputTokens"] = 4096
		configuration["reasoningEffort"] = "medium"
		request("PUT", "/api/v1/admin/models/"+chat.ID, modelInput, admin, true, 400)
		configuration["reasoningEffort"] = "high"
		configuration["extraBody"] = map[string]any{"model": "escape"}
		request("PUT", "/api/v1/admin/models/"+chat.ID, modelInput, admin, true, 400)
		delete(configuration, "extraBody")
		modelInput["upstreamModel"] = "changed-identity"
		request("PUT", "/api/v1/admin/models/"+chat.ID, modelInput, admin, true, 400)
		modelInput["upstreamModel"] = *chat.UpstreamModel
		decodeBillingResponse(t, request("PUT", "/api/v1/admin/models/"+chat.ID, modelInput, admin, true, 200), &chat)
		request("PUT", "/api/v1/admin/models/"+chat.ID, modelInput, admin, true, 409)
		if chat.Version != 2 || !chat.Enabled || *chat.ChatConfig.MaxOutputTokens != 4096 {
			t.Fatal("failed saves changed version or configuration")
		}
		listModel(chat.ID)
		if _, e := service.ResolveExecution(ctx, chat.ID, "1", map[string]any{}); e != models.ErrInvalid {
			t.Fatal("chat entered image execution")
		}
		// Existing media inputs cannot carry chat fields, even on disabled updates.
		request("PUT", "/api/v1/admin/models/"+a.ID, map[string]any{"connectionId": a.ConnectionID, "templateId": a.TemplateID, "version": 2, "enabled": false, "chatConfig": configuration}, admin, true, 400)
		request("POST", "/api/v1/admin/models", map[string]any{"connectionId": a.ConnectionID, "templateId": a.TemplateID, "enabled": true}, admin, true, 409)
		// Omitted chat fields preserve values on quick toggles.
		modelInput = map[string]any{"connectionId": c.ID, "templateId": models.ChatTemplateID, "name": chat.Name, "version": chat.Version, "enabled": false}
		decodeBillingResponse(t, request("PUT", "/api/v1/admin/models/"+chat.ID, modelInput, admin, true, 200), &chat)
		reloaded, e := other.Models(ctx)
		if e != nil {
			t.Fatal(e)
		}
		found := false
		for _, row := range reloaded {
			if row.ID == chat.ID {
				found = true
				if row.Enabled || row.ChatConfig.ReasoningEffort != "high" || *row.UpstreamModel != "vendor/model-a:latest" {
					t.Fatal("chat configuration lost after service reload")
				}
			}
		}
		if !found {
			t.Fatal("chat configuration missing")
		}
		input["version"] = c.Version
		input["enabled"] = false
		request("PUT", "/api/v1/admin/connections/"+c.ID, input, admin, true, 200)
		modelInput["version"] = chat.Version
		modelInput["enabled"] = true
		request("PUT", "/api/v1/admin/models/"+chat.ID, modelInput, admin, true, 400)
		afterJSON, _ := json.Marshal(readPublic())
		if !bytes.Equal(beforeJSON, afterJSON) {
			t.Fatal("chat configuration changed the public media catalog")
		}
		// Partial unique indexes protect callers outside the normal service as well.
		duplicate := second
		if e := db.ORM.First(&duplicate, "id = ?", second.ID).Error; e != nil {
			t.Fatal(e)
		}
		duplicate.ID = "71ee1a92-3912-47eb-bc98-f83a351c29d0"
		if e := db.ORM.Create(&duplicate).Error; e == nil {
			t.Fatal("database accepted duplicate chat binding")
		}
		duplicate = a
		duplicate.ID = "71ee1a92-3912-47eb-bc98-f83a351c29d1"
		duplicate.OverridesJSON = "{}"
		if e := db.ORM.Create(&duplicate).Error; e == nil {
			t.Fatal("database lost media unique constraint")
		}
		db.ORM.Table("river_job").Count(&jobsAfter)
		if jobsBefore != jobsAfter {
			t.Fatal("configuration enqueued generation work")
		}
		for _, path := range []string{"/api/v1/admin/connections", "/api/v1/admin/models",
			"/api/v1/admin/model-catalog"} {
			w := request("GET", path, nil, admin, false, 200)
			if strings.Contains(w.Body.String(), "chat-private-key") || strings.Contains(w.Body.String(), "chat-private-header") {
				t.Fatal("chat secret leaked in API")
			}
		}
		for _, path := range []string{"connections", "models", "model-catalog"} {
			request("GET", "/api/v1/admin/"+path, nil, "", false, 401)
			request("GET", "/api/v1/admin/"+path, nil, user, false, 403)
			request("GET", "/api/v1/admin/agent/"+path, nil, admin, false, 404)
		}
		var catalog struct{ Models []models.Published }
		decodeBillingResponse(t, request("GET", "/api/v1/admin/models", nil, admin, false, 200), &catalog)
		var order []models.OrderItem
		var hasChat, hasImage bool
		for _, m := range catalog.Models {
			order = append(order, models.OrderItem{ID: m.ID, Version: m.Version})
			hasChat = hasChat || m.ID == chat.ID
			hasImage = hasImage || m.ID == a.ID
		}
		if !hasChat || !hasImage {
			t.Fatal("incomplete mixed catalog")
		}
		request("PUT", "/api/v1/admin/model-order", map[string]any{"items": order[1:]}, admin, true, 409)
		request("PUT", "/api/v1/admin/model-order", map[string]any{"items": order}, admin, true, 204)
		request("PUT", "/api/v1/admin/model-order", map[string]any{"items": order}, admin, true, 409)
		if strings.Contains(logs.String(), "chat-private-key") || strings.Contains(logs.String(), "chat-private-header") {
			t.Fatal("chat credential logged")
		}
	})
	t.Run("archive preserves historical references and permits explicit re-add", func(t *testing.T) {
		yes := true
		c, err := service.SaveConnection(ctx, "", models.ConnectionInput{
			Name: "Archive fixture", Provider: "apimart", BaseURL: "https://api.apimart.ai/v1",
			APIKey: "archive-fixture-secret", Enabled: &yes,
		})
		if err != nil {
			t.Fatal(err)
		}
		row, err := service.SaveModel(ctx, "", models.ModelInput{ConnectionID: c.ID, TemplateID: "apimart:seedream-4.5", Enabled: &yes})
		if err != nil {
			t.Fatal(err)
		}
		task := generation.Task{ID: "bd100000-0000-4000-8000-000000000001", UserID: "models-test-user", RequestID: "bd100000-0000-4000-8000-000000000002", NodeID: "bd100000-0000-4000-8000-000000000003", Kind: "image", RequestHash: "archive-fixture", ModelID: row.ID, ConnectionID: c.ID, ModelName: row.Name, TemplateRevision: "apimart-2026-10-22", UpstreamModel: "seedream-4.5", Prompt: "history", ParametersJSON: "{}", InputAssetsJSON: "[]", EncryptedRuntime: []byte{1}, Status: "failed"}
		if err := db.ORM.Create(&task).Error; err != nil {
			t.Fatal(err)
		}
		defer db.ORM.Where("id = ?", task.ID).Delete(&generation.Task{})
		path := "/api/v1/admin/models/" + row.ID
		version := map[string]int64{"version": row.Version}
		request("DELETE", path, version, user, true, 403)
		request("DELETE", path, version, admin, false, 403)
		request("DELETE", "/api/v1/admin/agent/models/"+row.ID, version, admin, true, 404)
		request("DELETE", path, map[string]int64{"version": row.Version + 1}, admin, true, 409)
		request("DELETE", path, version, admin, true, 204)
		var stored models.Published
		if err := db.ORM.First(&stored, "id = ?", row.ID).Error; err != nil || stored.ArchivedAt == nil || stored.Enabled || stored.Version != row.Version+1 {
			t.Fatal("archive not durable", err)
		}
		var history generation.Task
		if err := db.ORM.First(&history, "id = ?", task.ID).Error; err != nil || history.ModelID != row.ID {
			t.Fatal("historical task reference changed", err)
		}
		active, err := service.Models(ctx)
		if err != nil {
			t.Fatal(err)
		}
		for _, m := range active {
			if m.ID == row.ID {
				t.Fatal("archived row leaked into management")
			}
		}
		for _, m := range readPublic() {
			if m.ID == row.ID {
				t.Fatal("archived row remained executable")
			}
		}
		if _, err := service.ResolveExecution(ctx, row.ID, "apimart-2026-10-22", map[string]any{"ratio": "16:9", "resolution": "2K"}); err != models.ErrNotFound {
			t.Fatal("archived model accepted a new generation", err)
		}
		replacement, err := service.SaveModel(ctx, "", models.ModelInput{ConnectionID: c.ID, TemplateID: row.TemplateID, Enabled: &yes})
		if err != nil || replacement.ID == row.ID {
			t.Fatal("explicit re-add could not preserve historical binding", err)
		}
		// A later failure in a bulk cleanup rolls back earlier archives in that transaction.
		err = db.ORM.Transaction(func(tx *gorm.DB) error {
			scoped := service.WithDB(tx)
			if err := scoped.ArchiveModel(ctx, replacement.ID, replacement.Version); err != nil {
				return err
			}
			return scoped.ArchiveModel(ctx, replacement.ID, replacement.Version)
		})
		if err == nil {
			t.Fatal("invalid bulk operation succeeded")
		}
		stored = models.Published{}
		if err := db.ORM.First(&stored, "id = ?", replacement.ID).Error; err != nil || stored.ArchivedAt != nil {
			t.Fatal("partial bulk cleanup committed", err)
		}
	})
	t.Run("reviewed Seedream Pro contract rejects stale revisions without rewriting config", func(t *testing.T) {
		yes := true
		c, err := service.SaveConnection(ctx, "", models.ConnectionInput{
			Name: "Seedream Pro contract fixture", Provider: "apimart", BaseURL: "https://api.apimart.ai/v1",
			APIKey: "contract-fixture-secret", Enabled: &yes,
		})
		if err != nil {
			t.Fatal(err)
		}
		row, err := service.SaveModel(ctx, "", models.ModelInput{ConnectionID: c.ID, TemplateID: "apimart:seedream-5-0-pro", Enabled: &yes})
		if err != nil {
			t.Fatal(err)
		}
		params := map[string]any{"ratio": "16:9", "resolution": "2K"}
		listModel(row.ID)
		if _, err := service.ResolveExecution(ctx, row.ID, "apimart-2026-10-26-v2", params); err != models.ErrConflict {
			t.Fatal("old node revision was silently accepted", err)
		}
		var revision string
		for _, model := range readPublic() {
			if model.ID == row.ID {
				revision = model.Revision
			}
		}
		if revision == "" {
			t.Fatal("reviewed model missing from public catalog")
		}
		if _, err := service.ResolveExecution(ctx, row.ID, revision, params); err != nil {
			t.Fatal("reviewed parameters rejected", err)
		}
		params["ratio"] = "9:21"
		if _, err := service.ResolveExecution(ctx, row.ID, revision, params); err != models.ErrInvalid {
			t.Fatal("unsupported ratio accepted", err)
		}
		bad := map[string]models.ParameterOverride{"ratio": {Allowed: []any{"9:21"}, Default: "9:21"}}
		if _, err := service.SaveModel(ctx, row.ID, models.ModelInput{ConnectionID: c.ID, TemplateID: row.TemplateID, Enabled: &yes, Version: row.Version, Overrides: &bad}); err != models.ErrInvalid {
			t.Fatal("administrator expanded the reviewed contract", err)
		}
		var stored models.Published
		if err := db.ORM.First(&stored, "id = ?", row.ID).Error; err != nil || stored.Version != row.Version || stored.OverridesJSON != row.OverridesJSON {
			t.Fatal("rejected write modified stored configuration", err)
		}
	})
	runAdminRequest := func(method, path string, body any, asAdmin bool, want int) *httptest.ResponseRecorder {
		token := user
		if asAdmin {
			token = admin
		}
		return request(method, path, body, token, true, want)
	}
	t.Run("channel operations and call logs", func(t *testing.T) {
		testChannelOperations(t, db.ORM, store, listModel, runAdminRequest)
	})
	t.Run("delete channel", func(t *testing.T) {
		testDeleteChannel(t, db.ORM, runAdminRequest)
	})
}

func assertRichDirectory(t *testing.T, raw, host string) {
	t.Helper()
	var directory struct {
		Models []string                 `json:"models"`
		Items  []apimart.DirectoryModel `json:"items"`
	}
	if err := json.Unmarshal([]byte(raw), &directory); err != nil || len(directory.Models) != 1 ||
		len(directory.Items) != 1 || directory.Models[0] != "Model-A" || strings.Contains(raw, "test-"+host) {
		t.Fatal("unexpected directory", raw)
	}
	item := directory.Items[0]
	if item.DisplayName != "模型 A" || item.ModelType != "video" || item.DefaultParameters["durationSeconds"] != "5" ||
		item.DefaultParameters["aspectRatio"] != "16:9" || len(item.Options["resolution"]) != 2 ||
		len(item.Options["aspectRatio"]) != 2 {
		t.Fatal("directory metadata missing", raw)
	}
}
