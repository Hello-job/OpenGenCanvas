package apimart

// MiniMax uses the same hardened outbound client and encrypted connection policy.
// All response errors are reduced to stable codes; provider bodies never reach logs or HTTP.
import (
	"bytes"
	"context"
	"encoding/hex"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"strings"

	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/outbound"
)

type miniMaxResponse struct {
	Base *struct {
		Code *int `json:"status_code"`
	} `json:"base_resp"`
}

func (r miniMaxResponse) check() error {
	if r.Base == nil || r.Base.Code == nil {
		return &Error{Code: "upstream_invalid_response", Uncertain: true}
	}
	switch *r.Base.Code {
	case 0:
		return nil
	case 1002:
		return &Error{Code: "upstream_rate_limited"}
	case 1004, 2049:
		return &Error{Code: "upstream_unauthorized"}
	case 1008:
		return &Error{Code: "upstream_insufficient_balance"}
	case 1001, 1006:
		return &Error{Code: "upstream_unavailable", Uncertain: true}
	default:
		return &Error{Code: "upstream_invalid_input"}
	}
}

type SystemVoice struct {
	Key  string `json:"voice_id"`
	Name string `json:"voice_name"`
}

func (c *Client) MiniMaxVoices(ctx context.Context, conn models.RuntimeConnection) ([]SystemVoice, error) {
	var r struct {
		miniMaxResponse
		Voices []SystemVoice `json:"system_voice"`
	}
	if e := c.request(ctx, conn, "POST", "/get_voice", map[string]string{"voice_type": "system"}, &r); e != nil {
		return nil, e
	}
	if e := r.check(); e != nil {
		return nil, e
	}
	if len(r.Voices) == 0 || len(r.Voices) > 2000 {
		return nil, &Error{Code: "upstream_invalid_response"}
	}
	for _, v := range r.Voices {
		if strings.TrimSpace(v.Key) == "" || len(v.Key) > 256 || len([]rune(v.Name)) > 150 || strings.ContainsAny(v.Key, "\x00\r\n") {
			return nil, &Error{Code: "upstream_invalid_response"}
		}
	}
	return r.Voices, nil
}
func (c *Client) MiniMaxUploadVoice(ctx context.Context, conn models.RuntimeConnection, data []byte, mime string) (int64, error) {
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	if e := w.WriteField("purpose", "voice_clone"); e != nil {
		return 0, e
	}
	ext := "wav"
	if mime == "audio/mpeg" {
		ext = "mp3"
	}
	f, e := w.CreateFormFile("file", "sample."+ext)
	if e != nil {
		return 0, e
	}
	if _, e = f.Write(data); e != nil {
		return 0, e
	}
	if e = w.Close(); e != nil {
		return 0, e
	}
	var r struct {
		miniMaxResponse
		File struct {
			ID int64 `json:"file_id"`
		} `json:"file"`
	}
	if e = c.requestData(ctx, conn, "POST", "/files/upload", &buf, w.FormDataContentType(), &r); e != nil {
		return 0, e
	}
	if e = r.check(); e != nil {
		return 0, e
	}
	if r.File.ID <= 0 {
		return 0, &Error{Code: "upstream_invalid_response"}
	}
	return r.File.ID, nil
}
func (c *Client) MiniMaxClone(ctx context.Context, conn models.RuntimeConnection, fileID int64, voice string) error {
	// No text is sent: cloning does not silently generate a paid preview.
	var r struct {
		miniMaxResponse
		Sensitive bool `json:"input_sensitive"`
	}
	if e := c.request(ctx, conn, "POST", "/voice_clone", map[string]any{"file_id": fileID, "voice_id": voice}, &r); e != nil {
		return e
	}
	if e := r.check(); e != nil {
		return e
	}
	if r.Sensitive {
		return &Error{Code: "upstream_invalid_input"}
	}
	return nil
}
func (c *Client) MiniMaxSpeech(ctx context.Context, conn models.RuntimeConnection,
	model, prompt, voice string, params map[string]any) ([]byte, error) {
	settings := map[string]any{"voice_id": voice, "speed": params["speed"]}
	for _, key := range []string{"vol", "pitch", "emotion"} {
		if value, ok := params[key]; ok && value != "auto" {
			settings[key] = value
		}
	}
	body := map[string]any{"model": model, "text": prompt, "stream": false, "output_format": "hex",
		"voice_setting": settings,
		"audio_setting": map[string]any{"sample_rate": 24000, "format": "wav", "channel": 1}}
	raw, e := json.Marshal(body)
	if e != nil {
		return nil, &Error{Code: "upstream_invalid_input"}
	}
	req, e := http.NewRequestWithContext(ctx, "POST", strings.TrimRight(conn.BaseURL, "/")+"/t2a_v2", bytes.NewReader(raw))
	if e != nil {
		return nil, &Error{Code: "upstream_invalid_input"}
	}
	if _, e = outbound.ValidateURL(req.URL.String()); e != nil {
		return nil, &Error{Code: "outbound_address_blocked"}
	}
	for k, v := range conn.Headers {
		req.Header.Set(k, v)
	}
	req.Header.Set("Authorization", "Bearer "+conn.APIKey)
	req.Header.Set("Content-Type", "application/json")
	res, e := outbound.DoRecorded(req, "submit", c.HTTP.Do)
	if e != nil {
		if blocked := addressError(e); blocked != nil {
			return nil, blocked
		}
		return nil, &Error{Code: "upstream_unavailable", Uncertain: true}
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return nil, &Error{Code: code(res.StatusCode), Status: res.StatusCode,
			RetryAfter: res.Header.Get("Retry-After"), Uncertain: ambiguousStatus(res.StatusCode)}
	}
	data, e := io.ReadAll(io.LimitReader(res.Body, 65*1024*1024+1))
	if e != nil || len(data) > 65*1024*1024 {
		return nil, &Error{Code: "upstream_invalid_response", Uncertain: true}
	}
	var r struct {
		miniMaxResponse
		Data struct {
			Audio  string `json:"audio"`
			Status int    `json:"status"`
		} `json:"data"`
	}
	if json.Unmarshal(data, &r) != nil {
		return nil, &Error{Code: "upstream_invalid_response", Uncertain: true}
	}
	if e = r.check(); e != nil {
		return nil, e
	}
	if r.Data.Status != 2 || len(r.Data.Audio) == 0 || len(r.Data.Audio) > 64*1024*1024 {
		return nil, &Error{Code: "upstream_invalid_response", Uncertain: true}
	}
	decoded, e := hex.DecodeString(r.Data.Audio)
	if e != nil {
		return nil, &Error{Code: "upstream_invalid_response", Uncertain: true}
	}
	return decoded, nil
}
