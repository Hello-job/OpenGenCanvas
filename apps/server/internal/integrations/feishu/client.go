package feishu

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
)

const apiOrigin = "https://open.feishu.cn"
const authorizeEndpoint = "https://accounts.feishu.cn/open-apis/authen/v1/authorize"
const tokenEndpoint = apiOrigin + "/open-apis/authen/v2/oauth/token"

type tokenResponse struct {
	Code         int    `json:"code"`
	Error        string `json:"error"`
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
	TokenType    string `json:"token_type"`
	ExpiresIn    int64  `json:"expires_in"`
	Scope        string `json:"scope"`
}

// request never propagates provider messages, URLs or transport errors containing credentials.
func (s *Service) request(ctx context.Context, method, endpoint, token string, body, out any) error {
	var data []byte
	if body != nil {
		var err error
		data, err = json.Marshal(body)
		if err != nil {
			return ErrInvalid
		}
	}
	req, err := http.NewRequestWithContext(ctx, method, endpoint, bytes.NewReader(data))
	if err != nil {
		return ErrProvider
	}
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := s.client.Do(req)
	if err != nil {
		return ErrProvider
	}
	defer resp.Body.Close()
	if resp.StatusCode == 401 {
		return ErrAuthorization
	}
	if resp.StatusCode == 403 || resp.StatusCode == 404 {
		return ErrPermission
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return ErrProvider
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1024*1024+1))
	if err != nil || len(raw) > 1024*1024 {
		return ErrProvider
	}
	if json.Unmarshal(raw, out) != nil {
		return ErrProvider
	}
	return nil
}

func (s *Service) exchange(ctx context.Context, grant, value, verifier string) (tokenResponse, error) {
	body := map[string]string{"grant_type": grant, "client_id": s.config.AppID, "client_secret": s.config.AppSecret}
	if grant == "authorization_code" {
		body["code"], body["redirect_uri"], body["code_verifier"] = value, s.config.PublicURL+CallbackPath, verifier
	} else {
		body["refresh_token"] = value
	}
	var result tokenResponse
	if err := s.request(ctx, http.MethodPost, tokenEndpoint, "", body, &result); err != nil {
		return result, err
	}
	if result.Code != 0 || result.Error != "" || result.AccessToken == "" || result.RefreshToken == "" ||
		result.ExpiresIn < 60 || result.ExpiresIn > 365*86400 || !strings.EqualFold(result.TokenType, "Bearer") {
		return result, ErrAuthorization
	}
	return result, nil
}

func providerError(code int) error {
	switch code {
	case 0:
		return nil
	case 99991661, 99991663, 99991664, 99991668, 1061005, 1069701:
		return ErrAuthorization
	case 99991672, 99991679, 1770032, 1770034, 131006, 1061003, 1061004, 1061007, 970005:
		return ErrPermission
	default:
		return ErrProvider
	}
}
