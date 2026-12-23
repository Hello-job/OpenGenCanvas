package feishu

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

type setupResponse struct {
	Code                 int    `json:"code"`
	Error                string `json:"error"`
	DeviceCode           string `json:"device_code"`
	UserCode             string `json:"user_code"`
	VerificationURI      string `json:"verification_uri"`
	VerificationComplete string `json:"verification_uri_complete"`
	ExpiresIn            int    `json:"expires_in"`
	ExpireIn             int    `json:"expire_in"`
	Interval             int    `json:"interval"`
	ClientID             string `json:"client_id"`
	ClientSecret         string `json:"client_secret"`
	UserInfo             struct {
		OpenID string `json:"open_id"`
		Brand  string `json:"tenant_brand"`
	} `json:"user_info"`
	tokenResponse
}

func (s *Service) form(ctx context.Context, endpoint string, form url.Values,
	app *application, out any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, strings.NewReader(form.Encode()))
	if err != nil {
		return ErrProvider
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Accept", "application/json")
	if app != nil {
		req.SetBasicAuth(app.ID, app.Secret)
	}
	resp, err := s.client.Do(req)
	if err != nil {
		return ErrProvider
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 500 || resp.StatusCode >= 300 && resp.StatusCode < 400 {
		return ErrProvider
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 128*1024+1))
	if err != nil || len(raw) > 128*1024 || json.Unmarshal(raw, out) != nil {
		return ErrProvider
	}
	return nil
}

func (s *Service) beginRemote(ctx context.Context, row setupRequest, conn connection) (setupResponse, string, error) {
	form := url.Values{}
	endpoint := registrationEndpoint
	var app *application
	if row.Step == "application" {
		form.Set("action", "begin")
		form.Set("archetype", "PersonalAgent")
		form.Set("auth_method", "client_secret")
		form.Set("request_user_info", "open_id tenant_brand")
	} else {
		value, err := s.application(conn)
		if err != nil {
			return setupResponse{}, "", err
		}
		app = &value
		endpoint = deviceEndpoint
		form.Set("client_id", app.ID)
		form.Set("scope", row.RequestedScopes)
	}
	var result setupResponse
	if err := s.form(ctx, endpoint, form, app, &result); err != nil {
		return result, "", err
	}
	if result.Error == "invalid_scope" {
		return result, "", ErrScope
	}
	if result.Error != "" || result.Code != 0 || result.DeviceCode == "" {
		return result, "", ErrProvider
	}
	target := result.VerificationComplete
	if row.Step == "application" {
		if result.UserCode == "" {
			return result, "", ErrProvider
		}
		target = apiOrigin + "/page/cli?" + url.Values{"user_code": {result.UserCode}}.Encode()
	} else if target == "" {
		target = result.VerificationURI
	}
	if !safeVerificationURL(target, row.Step) {
		return result, "", ErrProvider
	}
	return result, target, nil
}

func safeVerificationURL(raw, step string) bool {
	u, err := url.Parse(raw)
	if err != nil || len(raw) > 4096 || u.Scheme != "https" || u.User != nil || u.Fragment != "" {
		return false
	}
	if step == "application" {
		return u.Host == "open.feishu.cn" && u.Path == "/page/cli"
	}
	return u.Host == "accounts.feishu.cn"
}
func remoteTiming(value setupResponse) (time.Duration, int) {
	seconds := value.ExpiresIn
	if value.ExpireIn > 0 {
		seconds = value.ExpireIn
	}
	if seconds <= 0 {
		seconds = 600
	}
	return time.Duration(min(seconds, 3600)) * time.Second, min(max(value.Interval, 5), 60)
}
func (s *Service) refreshToken(ctx context.Context, row connection, value string) (tokenResponse, error) {
	if row.Application == "" {
		return s.exchange(ctx, "refresh_token", value, "")
	}
	app, err := s.application(row)
	if err != nil {
		return tokenResponse{}, err
	}
	var result tokenResponse
	err = s.form(ctx, deviceTokenEndpoint, url.Values{"grant_type": {"refresh_token"}, "refresh_token": {value},
		"client_id": {app.ID}, "client_secret": {app.Secret}}, nil, &result)
	if err != nil {
		return result, err
	}
	if !validTokenResponse(result) {
		return result, ErrAuthorization
	}
	return result, nil
}
func validTokenResponse(token tokenResponse) bool {
	return token.Code == 0 && token.Error == "" && token.AccessToken != "" && token.RefreshToken != "" &&
		strings.EqualFold(token.TokenType, "Bearer") && token.ExpiresIn >= 60 && token.ExpiresIn <= 365*86400
}
