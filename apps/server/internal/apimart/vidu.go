package apimart

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/outbound"
)

type ViduAvatarInput struct {
	Image, Audio, Text, Voice, Motion, Resolution string
}

type viduAvatarRequest struct {
	Model      string `json:"model"`
	Image      string `json:"image"`
	Audio      string `json:"audio,omitempty"`
	Text       string `json:"text,omitempty"`
	Voice      string `json:"voice,omitempty"`
	Timeline   string `json:"timeline,omitempty"`
	Resolution string `json:"resolution"`
}

// Media bytes are resolved through the platform's owned asset store before dispatch.
func avatarDataURI(value string, types ...string) bool {
	header, payload, ok := strings.Cut(value, ",")
	if !ok || payload == "" {
		return false
	}
	for _, mime := range types {
		if header == "data:"+mime+";base64" {
			return true
		}
	}
	return false
}

func (in ViduAvatarInput) request() (viduAvatarRequest, error) {
	invalid := &Error{Code: "upstream_invalid_input"}
	if !avatarDataURI(in.Image, "image/png", "image/jpeg", "image/webp") ||
		(in.Resolution != "540p" && in.Resolution != "720p") {
		return viduAvatarRequest{}, invalid
	}
	if in.Audio != "" {
		if in.Text != "" || in.Voice != "" || !avatarDataURI(in.Audio,
			"audio/mpeg", "audio/wav") {
			return viduAvatarRequest{}, invalid
		}
	} else if strings.TrimSpace(in.Text) == "" || utf8.RuneCountInString(in.Text) > 10000 ||
		in.Voice != "" && !models.ValidDigitalHumanVoice(in.Voice) {
		return viduAvatarRequest{}, invalid
	}
	body := viduAvatarRequest{
		Model: "vidu-s2", Image: in.Image, Audio: in.Audio, Text: in.Text,
		Voice: in.Voice, Resolution: in.Resolution,
	}
	if motion := strings.TrimSpace(in.Motion); motion != "" {
		action := map[string]any{"text": motion, "time_range": [2]int{0, 1}}
		raw, err := json.Marshal(map[string]any{"actions": []map[string]any{action}})
		if err != nil {
			return viduAvatarRequest{}, invalid
		}
		body.Timeline = string(raw)
	}
	return body, nil
}

func validViduID(id string) bool {
	n, err := strconv.ParseInt(id, 10, 64)
	return err == nil && n > 0 && strconv.FormatInt(n, 10) == id
}

func (c *Client) SubmitViduAvatar(
	ctx context.Context, conn models.RuntimeConnection, input ViduAvatarInput,
) (string, error) {
	if conn.Provider != "vidu" {
		return "", &Error{Code: "upstream_invalid_input"}
	}
	body, err := input.request()
	if err != nil {
		return "", err
	}
	var result struct {
		ID json.Number `json:"task_id"`
	}
	if err := c.request(ctx, conn, http.MethodPost, "/ent/s_avatar/offline", body, &result); err != nil {
		return "", err
	}
	if !validViduID(result.ID.String()) {
		return "", &Error{Code: "upstream_invalid_response", Uncertain: true}
	}
	return result.ID.String(), nil
}

type viduAvatarResult struct {
	ID        json.Number `json:"id"`
	State     string      `json:"state"`
	Type      string      `json:"type"`
	Model     string      `json:"model"`
	Progress  float64     `json:"progress"`
	ErrorCode string      `json:"err_code"`
	Credits   *int        `json:"credits"`
	Duration  int         `json:"duration"`
	Creations []struct {
		URL            string `json:"url"`
		WatermarkedURL string `json:"watermarked_url"`
	} `json:"creations"`
}

func (r viduAvatarResult) bill() *metering.Receipt {
	if r.Credits == nil || *r.Credits < 0 || r.Duration < 0 {
		return nil
	}
	credits := strconv.Itoa(*r.Credits)
	// Vidu reports provider credits. The amount paid for those credits depends on the account.
	return &metering.Receipt{Source: "vidu_task_status", Currency: "VIDU_CREDIT",
		Amount: credits, Credits: credits, DurationSeconds: r.Duration}
}

func (r viduAvatarResult) task() (Task, error) {
	switch r.State {
	case "created", "queueing", "processing":
		return Task{Status: "processing", Progress: max(0, min(99, int(r.Progress)))}, nil
	case "failed":
		return Task{Status: "failed", ErrorCode: viduFailure(r.ErrorCode), Bill: r.bill()}, nil
	case "success":
		if len(r.Creations) != 1 {
			return Task{}, &Error{Code: "upstream_invalid_outputs"}
		}
		url := r.Creations[0].WatermarkedURL
		if url == "" {
			url = r.Creations[0].URL
		}
		if _, err := outbound.ValidateURL(url); err != nil {
			return Task{}, &Error{Code: "upstream_invalid_outputs"}
		}
		task := Task{Status: "completed", Progress: 100, ImageURL: url, Bill: r.bill(), DurationSeconds: r.Duration}
		if r.Credits != nil {
			task.ProviderCredits = *r.Credits
		}
		return task, nil
	default:
		return Task{}, &Error{Code: "upstream_invalid_response"}
	}
}

func viduFailure(code string) string {
	switch code {
	case "AuditSubmitIllegal", "CreationPolicyViolation":
		return "upstream_content_rejected"
	case "ImageFormatInvalid", "ImageSizeInvalid", "FieldInvalid", "NoFaceDetected", "MultiFaceDetected",
		"ImageCheckBodyJointsFailed", "ImageCheckFaceFailed", "ImageObjectsUndetected":
		return "upstream_invalid_input"
	case "CreditInsufficient":
		return "upstream_insufficient_balance"
	default:
		return "upstream_generation_failed"
	}
}

func (c *Client) PollViduAvatar(ctx context.Context, conn models.RuntimeConnection, id string) (Task, error) {
	if conn.Provider != "vidu" || !validViduID(id) {
		return Task{}, &Error{Code: "upstream_invalid_input"}
	}
	var result viduAvatarResult
	if err := c.request(ctx, conn, http.MethodGet, "/ent/v2/tasks/"+id+"/creations", nil, &result); err != nil {
		return Task{}, err
	}
	if result.ID.String() != id || result.Type != "" && result.Type != "offline_avatar" ||
		result.Model != "" && result.Model != "vidu-s2" && result.Model != "vidus2" {
		return Task{}, &Error{Code: "upstream_invalid_response"}
	}
	return result.task()
}

func (c *Client) testVidu(ctx context.Context, conn models.RuntimeConnection) error {
	var result struct {
		Remains   []struct{} `json:"remains"`
		Remaining []struct{} `json:"remaining_credits"`
	}
	if err := c.request(ctx, conn, http.MethodGet, "/ent/v2/credits", nil, &result); err != nil {
		return err
	}
	if result.Remains == nil && result.Remaining == nil {
		return &Error{Code: "upstream_invalid_response"}
	}
	return nil
}
