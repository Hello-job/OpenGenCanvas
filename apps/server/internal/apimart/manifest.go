package apimart

import (
	"bytes"
	"context"
	"encoding/json"
	"net/url"
	"strconv"
	"strings"
	"time"

	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/newapi"
)

func readSelector(value any, path string) any {
	for _, key := range strings.Split(path, ".") {
		switch node := value.(type) {
		case map[string]any:
			value = node[key]
		case []any:
			i, err := strconv.ParseUint(key, 10, 32)
			if err != nil || i >= uint64(len(node)) {
				return nil
			}
			value = node[i]
		default:
			return nil
		}
	}
	return value
}

func readString(value any, path string) string {
	v, _ := readSelector(value, path).(string)
	return v
}

type manifestReply struct{ value any }

func (r *manifestReply) UnmarshalJSON(raw []byte) error {
	d := json.NewDecoder(bytes.NewReader(raw))
	d.UseNumber()
	return d.Decode(&r.value)
}
func mappedValue(body any, path string) string {
	if path == "" {
		return ""
	}
	switch v := readSelector(body, path).(type) {
	case string:
		return v
	case json.Number:
		return v.String()
	}
	return ""
}
func mappedMetadata(m models.Manifest, body any) Task {
	t := Task{Status: "completed"}
	if v, e := strconv.Atoi(mappedValue(body, m.ProgressPath)); e == nil && v >= 0 && v <= 100 {
		t.Progress = min(v, 94)
	}
	if p := m.Poll; p != nil {
		t.ProviderStage = p.Stages[mappedValue(body, p.StagePath)]
		if count, err := strconv.ParseInt(mappedValue(body, p.QueueAheadPath), 10, 32); err == nil && count >= 0 {
			t.QueueAhead = int(count)
		}
	}
	if b := m.Bill; b != nil {
		if amount := money(json.Number(mappedValue(body, b.AmountPath))); amount != "" {
			t.Bill = &metering.Receipt{Source: "manifest", Currency: b.Currency, Amount: amount}
		}
	}
	if code := m.Errors[mappedValue(body, m.ErrorPath)]; code != "" {
		t.ErrorCode = code
	}
	return t
}

func mappedUsage(m models.Manifest, body any) json.RawMessage {
	usage := map[string]any{}
	if m.UsagePath != "" {
		source, _ := readSelector(body, m.UsagePath).(map[string]any)
		for k, v := range source {
			if k != "_meters" {
				usage[k] = v
			}
		}
	}
	fields := metering.Extract(m.Meters, func(path string) string { return mappedValue(body, path) })
	if len(fields) > 0 {
		usage["_meters"] = fields
	}
	if len(usage) == 0 {
		return nil
	}
	raw, _ := json.Marshal(usage)
	return raw
}

func mappedResult(m models.Manifest, body any, video bool) (Task, error) {
	result := mappedMetadata(m, body)
	result.Usage = mappedUsage(m, body)
	if m.Poll == nil && result.ErrorCode != "" {
		result.Status = "failed"
		return result, nil
	}
	if p := m.Poll; p != nil {
		result.Status = p.States[mappedValue(body, p.StatusPath)]
		switch result.Status {
		case "":
			return Task{}, &Error{Code: "upstream_invalid_response"}
		case "failed", "cancelled":
			if result.ErrorCode == "" {
				result.ErrorCode = "upstream_failed"
			}
			return result, nil
		case "processing":
			return result, nil
		}
	}
	raw, _ := json.Marshal(readSelector(body, m.ResultPath))
	outputs, err := imageOutputs([]wireImage{{URL: raw}})
	if err != nil {
		return Task{}, err
	}
	if len(outputs) == 0 || video && len(outputs) != 1 {
		return Task{}, &Error{Code: "upstream_invalid_outputs"}
	}
	result.Outputs = outputs
	result.ImageURL = outputs[0].URL
	return result, nil
}

func (c *Client) SubmitManifest(ctx context.Context, conn models.RuntimeConnection, model, prompt string,
	params map[string]any, images, videos []string, audio string, p models.MediaProtocol, video bool,
) (string, *Task, error) {
	m := p.Manifest
	invalid := &Error{Code: "upstream_invalid_input"}
	if m == nil || !m.Valid() || c.Deployment.IsPrivateTarget(conn.BaseURL) ||
		len(images) < p.MinImages || len(images) > p.MaxImages ||
		len(videos) < m.MinVideos || len(videos) > m.MaxVideos || !video && len(videos) > 0 ||
		audio != "" && (!video || m.AudioField == "") {
		return "", nil, invalid
	}
	body, ok := manifestBody(model, prompt, params, images, videos, audio, p)
	if !ok {
		return "", nil, invalid
	}
	if mimeType := m.BinaryAudioMIME(); mimeType != "" {
		if video || p.AudioMode != "tts" {
			return "", nil, invalid
		}
		return c.submitManifestAudio(ctx, conn, *m, mimeType, body)
	}
	var response manifestReply
	if err := c.requestManifest(ctx, conn, *m, body, &response); err != nil {
		return "", nil, err
	}
	unknown := &Error{Code: "upstream_invalid_response", Uncertain: true}
	if m.Poll == nil {
		result, err := mappedResult(*m, response.value, video)
		if err != nil {
			return "", nil, unknown
		}
		return "", &result, nil
	}
	id := mappedValue(response.value, m.Poll.IDPath)
	if !taskID.MatchString(id) {
		if code := mappedMetadata(*m, response.value).ErrorCode; code != "" {
			unknown.Code = code
		}
		return "", nil, unknown
	}
	if m.GatewayReceiptIDPath != "" {
		receipt := mappedValue(response.value, m.GatewayReceiptIDPath)
		if newapi.ValidRequestID(receipt) {
			return id, &Task{GatewayRequestID: receipt}, nil
		}
	}
	return id, nil, nil
}

func (c *Client) submitManifestAudio(ctx context.Context, conn models.RuntimeConnection, m models.Manifest,
	mimeType string, body map[string]any,
) (string, *Task, error) {
	if m.StreamAudio != nil {
		result := &manifestStreamReply{manifest: m}
		if err := c.requestManifest(ctx, conn, m, body, result); err != nil {
			return "", nil, err
		}
		return "", &result.result, nil
	}
	result := &manifestBinaryReply{mime: mimeType}
	if err := c.requestManifest(ctx, conn, m, body, result); err != nil {
		return "", nil, err
	}
	return "", &Task{Status: "completed", BinaryAudio: result.audio}, nil
}

func (t Task) PendingPollDelay(fallback time.Duration) time.Duration {
	switch {
	case t.QueueAhead > 500:
		return 2 * time.Minute
	case t.QueueAhead > 100:
		return time.Minute
	case t.QueueAhead > 20:
		return 30 * time.Second
	case t.QueueAhead > 0 || t.ProviderStage == "queued":
		return max(10*time.Second, fallback)
	default:
		return fallback
	}
}

func manifestBody(model, prompt string, params map[string]any, images, videos []string, audio string,
	p models.MediaProtocol,
) (map[string]any, bool) {
	m := p.Manifest
	body := map[string]any{m.ModelField: model, m.PromptField: prompt}
	if len(videos) > 0 {
		body[m.VideosField] = videos
	}
	if audio != "" {
		body[m.AudioField] = audio
	}
	if len(images) > 0 {
		if p.ImageField == "image_urls" {
			body[m.ImagesField] = images
		} else {
			body[m.ImagesField] = images[0]
		}
	}
	for key, v := range params {
		target, ok := p.Parameters[key]
		if _, exists := body[target]; !ok || exists {
			return nil, false
		}
		body[target] = v
	}
	return body, true
}

func (c *Client) PollManifest(ctx context.Context, conn models.RuntimeConnection, m models.Manifest, id string,
	video bool) (Task, error) {
	if !m.Valid() || m.Poll == nil || !taskID.MatchString(id) || c.Deployment.IsPrivateTarget(conn.BaseURL) {
		return Task{}, &Error{Code: "upstream_invalid_input"}
	}
	var response manifestReply
	path := manifestTaskPath(m.Poll.Path, m.Poll.IDQuery, id)
	if err := c.request(ctx, conn, "GET", path, nil, &response); err != nil {
		return Task{}, err
	}
	return mappedResult(m, response.value, video)
}

func manifestTaskPath(path, query, id string) string {
	if query != "" {
		return path + "?" + url.Values{query: {id}}.Encode()
	}
	return strings.Replace(path, "{id}", id, 1)
}
