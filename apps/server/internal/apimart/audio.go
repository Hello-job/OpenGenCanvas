package apimart

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"io"
	"net/http"
	"strings"

	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/outbound"
)

type AudioOutput struct {
	URL  string
	Name string
}
type AudioTask struct {
	Accounting Task
	Status     string
	Progress   int
	Outputs    []AudioOutput
}

func (c *Client) SubmitAudio(ctx context.Context, conn models.RuntimeConnection, model, prompt string, parameters map[string]any, p models.MediaProtocol) (string, []byte, error) {
	expected := map[string]string{"tts": "/audio/speech", "music": "/music/generations", "soundEffect": "/music/generations/sounds"}[p.AudioMode]
	if expected == "" || expected != p.Path {
		return "", nil, &Error{Code: "upstream_invalid_input"}
	}
	body := map[string]any{"model": model}
	for k, v := range p.Defaults {
		body[k] = v
	}
	for k, v := range parameters {
		target, ok := p.Parameters[k]
		if !ok || target == "model" || target == "prompt" || target == "input" {
			return "", nil, &Error{Code: "upstream_invalid_input"}
		}
		body[target] = v
	}
	if p.AudioMode == "music" && body["custom"] != true {
		delete(body, "duration")
	}
	if p.AudioMode != "tts" {
		body["prompt"] = prompt
		id, err := c.submit(ctx, conn, p.Path, body)
		return id, nil, err
	}
	body["input"] = prompt
	raw, err := json.Marshal(body)
	if err != nil {
		return "", nil, &Error{Code: "upstream_invalid_input"}
	}
	req, err := http.NewRequestWithContext(ctx, "POST", strings.TrimRight(conn.BaseURL, "/")+p.Path, bytes.NewReader(raw))
	if err != nil {
		return "", nil, &Error{Code: "upstream_invalid_input"}
	}
	if _, err = outbound.ValidateURL(req.URL.String()); err != nil {
		return "", nil, &Error{Code: "outbound_address_blocked"}
	}
	for k, v := range conn.Headers {
		req.Header.Set(k, v)
	}
	req.Header.Set("Authorization", "Bearer "+conn.APIKey)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "audio/wav")
	res, err := outbound.DoRecorded(req, "submit", c.HTTP.Do)
	if err != nil {
		if blocked := addressError(err); blocked != nil {
			return "", nil, blocked
		}
		return "", nil, &Error{Code: "upstream_unavailable", Uncertain: true}
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return "", nil, &Error{Code: code(res.StatusCode), Status: res.StatusCode,
			RetryAfter: res.Header.Get("Retry-After"), Uncertain: ambiguousStatus(res.StatusCode)}
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, 32*1024*1024+1))
	if err != nil || len(data) == 0 || len(data) > 32*1024*1024 {
		return "", nil, &Error{Code: "upstream_invalid_response", Uncertain: true}
	}
	completeSpeechHeader(data)
	return "", data, nil
}

// Some streaming PCM encoders cannot seek back to write the final RIFF lengths.
// Only seal paired stream markers after a complete bounded HTTP read. The archive
// still verifies the full structure, PCM format and sample alignment.
func completeSpeechHeader(data []byte) {
	const unknown = ^uint32(0)
	le := binary.LittleEndian
	if len(data) < 44 || string(data[:4]) != "RIFF" || string(data[8:12]) != "WAVE" || le.Uint32(data[4:8]) != unknown {
		return
	}
	for off := 12; off+8 <= len(data); {
		length := le.Uint32(data[off+4 : off+8])
		if string(data[off:off+4]) == "data" {
			payload := len(data) - off - 8
			if length == unknown && payload > 0 && payload%2 == 0 {
				le.PutUint32(data[4:8], uint32(len(data)-8))
				le.PutUint32(data[off+4:off+8], uint32(payload))
			}
			return
		}
		if uint64(length) > uint64(len(data)-off-8) {
			return
		}
		off += 8 + int(length) + int(length&1)
	}
}
func (c *Client) PollAudio(ctx context.Context, conn models.RuntimeConnection, id string) (AudioTask, error) {
	if !taskID.MatchString(id) {
		return AudioTask{}, &Error{Code: "upstream_invalid_response"}
	}
	var r struct {
		Code int
		Data struct {
			Error    json.RawMessage
			Usage    json.RawMessage
			Cost     json.Number
			Credits  json.Number `json:"credits_cost"`
			ID       string
			Status   string
			Progress int
			Result   struct {
				Music []struct {
					AudioURL string `json:"audio_url"`
					Title    string
					Status   string
				}
			}
		}
	}
	if err := c.request(ctx, conn, "GET", "/music/tasks/"+id, nil, &r); err != nil {
		return AudioTask{}, err
	}
	if r.Code != 200 || r.Data.ID != id || r.Data.Progress < 0 || r.Data.Progress > 100 {
		return AudioTask{}, &Error{Code: "upstream_invalid_response"}
	}
	result := AudioTask{Status: r.Data.Status, Progress: r.Data.Progress}
	result.Accounting = Task{Usage: r.Data.Usage, InputBilled: taskInputBilled(r.Data.Error)}
	if models.UsesAPIMartBilling(conn.Provider, conn.BaseURL) {
		result.Accounting.Bill = chargeBill("apimart_task_status", r.Data.Cost, r.Data.Credits)
	}
	switch result.Status {
	case "pending", "processing", "unknown", "failed", "cancelled":
		return result, nil
	case "completed":
	default:
		return result, &Error{Code: "upstream_invalid_response"}
	}
	if len(r.Data.Result.Music) == 0 || len(r.Data.Result.Music) > 17 {
		return result, &Error{Code: "upstream_invalid_outputs"}
	}
	for _, item := range r.Data.Result.Music {
		if _, err := outbound.ValidateURL(item.AudioURL); err != nil || len([]rune(item.Title)) > 200 || strings.ContainsRune(item.Title, 0) || (item.Status != "" && item.Status != "complete" && item.Status != "completed") {
			return result, &Error{Code: "upstream_invalid_outputs"}
		}
		result.Outputs = append(result.Outputs, AudioOutput{URL: item.AudioURL, Name: item.Title})
	}
	return result, nil
}
func (c *Client) DownloadAudio(ctx context.Context, raw string) ([]byte, error) {
	if _, err := outbound.ValidateURL(raw); err != nil {
		return nil, &Error{Code: "outbound_address_blocked"}
	}
	req, err := http.NewRequestWithContext(ctx, "GET", raw, nil)
	if err != nil {
		return nil, &Error{Code: "outbound_address_blocked"}
	}
	req.Header.Set("Accept", "audio/mpeg, audio/wav")
	res, err := outbound.DoRecorded(req, "download", c.HTTP.Do)
	if err != nil {
		return nil, &Error{Code: "upstream_unavailable"}
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return nil, &Error{Code: "upstream_unavailable"}
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, 32*1024*1024+1))
	if err != nil || len(data) > 32*1024*1024 {
		return nil, &Error{Code: "upstream_invalid_outputs"}
	}
	return data, nil
}
