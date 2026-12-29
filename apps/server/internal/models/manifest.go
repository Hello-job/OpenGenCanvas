package models

import (
	"opengencanvas.local/server/internal/metering"
	"regexp"
	"strings"
)

// A manifest only selects relative endpoints and request/response fields. Authentication,
// transport, billing, retry policy and result downloads remain server owned.
type Manifest struct {
	Meters                   []metering.Field  `json:"meters,omitempty"`
	GatewayReceiptIDPath     string            `json:"gatewayReceiptIdPath,omitempty"`
	GatewayReceiptUsesTaskID bool              `json:"gatewayReceiptUsesTaskId,omitempty"`
	Version                  int               `json:"version"`
	SubmitMethod             string            `json:"submitMethod,omitempty"`
	SubmitQuery              map[string]string `json:"submitQuery,omitempty"`
	SubmitHeaders            map[string]string `json:"submitHeaders,omitempty"`
	SubmitBody               map[string]any    `json:"submitBody,omitempty"`
	SubmitPath               string            `json:"submitPath"`
	SubmitEncoding           string            `json:"submitEncoding,omitempty"`
	ModelField               string            `json:"modelField"`
	PromptField              string            `json:"promptField"`
	ImagesField              string            `json:"imagesField,omitempty"`
	Upload                   *ManifestUpload   `json:"upload,omitempty"`
	VideosField              string            `json:"videosField,omitempty"`
	MinVideos                int               `json:"minVideos,omitempty"`
	MaxVideos                int               `json:"maxVideos,omitempty"`
	VideoUpload              *ManifestUpload   `json:"videoUpload,omitempty"`
	AudioField               string            `json:"audioField,omitempty"`
	AudioUpload              *ManifestUpload   `json:"audioUpload,omitempty"`
	Poll                     *ManifestPoll     `json:"poll,omitempty"`
	Cancel                   *ManifestCancel   `json:"cancel,omitempty"`
	ResultPath               string            `json:"resultPath,omitempty"`
	ResponseEncoding         string            `json:"responseEncoding,omitempty"`
	StreamAudio              *ManifestStream   `json:"streamAudio,omitempty"`
	UsagePath                string            `json:"usagePath,omitempty"`
	ProgressPath             string            `json:"progressPath,omitempty"`
	ErrorPath                string            `json:"errorPath,omitempty"`
	Errors                   map[string]string `json:"errors,omitempty"`
	Bill                     *ManifestBill     `json:"bill,omitempty"`
}
type ManifestBill struct {
	AmountPath string `json:"amountPath"`
	Currency   string `json:"currency"`
}
type ManifestUpload struct {
	Encoding   string `json:"encoding,omitempty"`
	Path       string `json:"path"`
	Field      string `json:"field"`
	ResultPath string `json:"resultPath"`
	ResultKind string `json:"resultKind,omitempty"`
}
type ManifestPoll struct {
	Path           string            `json:"path"`
	IDQuery        string            `json:"idQuery,omitempty"`
	IDPath         string            `json:"idPath"`
	StatusPath     string            `json:"statusPath"`
	States         map[string]string `json:"states"`
	StagePath      string            `json:"stagePath,omitempty"`
	Stages         map[string]string `json:"stages,omitempty"`
	QueueAheadPath string            `json:"queueAheadPath,omitempty"`
}

var manifestPath = regexp.MustCompile(`^(/[A-Za-z0-9_-][A-Za-z0-9_.-]{0,63}){1,10}$`)
var selector = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}(\.[A-Za-z0-9_-]{1,64}){0,9}$`)

func (p ManifestPoll) valid() bool {
	path := strings.Replace(p.Path, "{id}", "id", 1)
	if p.IDQuery != "" {
		path = p.Path
		if !mediaIdentifier.MatchString(p.IDQuery) {
			return false
		}
	} else if strings.Count(p.Path, "{id}") != 1 {
		return false
	}
	if !manifestPath.MatchString(path) || !selector.MatchString(p.IDPath) ||
		!selector.MatchString(p.StatusPath) || len(p.States) > 32 {
		return false
	}
	seen := map[string]bool{}
	for from, to := range p.States {
		if !selector.MatchString(from) {
			return false
		}
		switch to {
		case "processing", "completed", "failed", "cancelled":
			seen[to] = true
		default:
			return false
		}
	}
	return seen["completed"] && seen["failed"] && p.validScheduling()
}

func (p ManifestPoll) validScheduling() bool {
	if (p.StagePath == "") != (len(p.Stages) == 0) || len(p.Stages) > 16 ||
		p.StagePath != "" && !selector.MatchString(p.StagePath) ||
		p.QueueAheadPath != "" && !selector.MatchString(p.QueueAheadPath) {
		return false
	}
	for from, to := range p.Stages {
		if !selector.MatchString(from) || to != "queued" && to != "generating" && to != "saving" {
			return false
		}
	}
	return true
}

func (m Manifest) validMetadata() bool {
	if m.ProgressPath != "" && (m.Poll == nil || !selector.MatchString(m.ProgressPath)) {
		return false
	}
	if b := m.Bill; b != nil && (!selector.MatchString(b.AmountPath) || b.Currency != "USD" && b.Currency != "CNY") {
		return false
	}
	if (m.ErrorPath == "") != (len(m.Errors) == 0) || len(m.Errors) > 64 ||
		m.ErrorPath != "" && !selector.MatchString(m.ErrorPath) {
		return false
	}
	for k, v := range m.Errors {
		if !selector.MatchString(k) {
			return false
		}
		switch v {
		case "upstream_failed", "upstream_invalid_input", "upstream_rate_limited", "upstream_insufficient_balance",
			"upstream_unauthorized", "upstream_unavailable":
		default:
			return false
		}
	}
	return true
}

func (m Manifest) Valid() bool {
	if m.Cancel != nil && (m.Poll == nil || !m.Cancel.valid(*m.Poll)) {
		return false
	}
	if !metering.ValidFields(m.Meters, selector.MatchString) || !m.validMetadata() ||
		!m.validGatewayReceipt() || m.Version != 1 || !m.validSubmit() ||
		!m.validResponse() ||
		m.UsagePath != "" && !selector.MatchString(m.UsagePath) || !mediaIdentifier.MatchString(m.ModelField) ||
		!mediaIdentifier.MatchString(m.PromptField) || m.ModelField == m.PromptField {
		return false
	}
	switch m.SubmitEncoding {
	case "", "json", "form", "multipart":
	default:
		return false
	}
	if m.ImagesField != "" && (!mediaIdentifier.MatchString(m.ImagesField) || m.ImagesField == m.ModelField ||
		m.ImagesField == m.PromptField) {
		return false
	}
	if !validManifestUpload(m.Upload, m.ImagesField) || !m.validVideos() || !m.validAudioReference() {
		return false
	}
	return m.Poll == nil || m.Poll.valid()
}

func (m Manifest) BinaryAudioMIME() string {
	switch m.ResponseEncoding {
	case "audio-wav", "audio-json-wav":
		return "audio/wav"
	case "audio-mp3", "audio-json-mp3":
		return "audio/mpeg"
	default:
		return ""
	}
}

func (m Manifest) validResponse() bool {
	if m.ResponseEncoding == "" {
		return m.StreamAudio == nil && selector.MatchString(m.ResultPath)
	}
	if m.BinaryAudioMIME() == "" || m.Poll != nil || m.ResultPath != "" {
		return false
	}
	if m.ResponseEncoding == "audio-json-wav" || m.ResponseEncoding == "audio-json-mp3" {
		return m.StreamAudio != nil && m.StreamAudio.valid()
	}
	return m.StreamAudio == nil && len(m.Meters) == 0 && m.UsagePath == "" && m.ErrorPath == "" && m.Bill == nil
}

func (m Manifest) validAudioReference() bool {
	if m.AudioField == "" {
		return m.AudioUpload == nil
	}
	return mediaIdentifier.MatchString(m.AudioField) && m.AudioField != m.ModelField &&
		m.AudioField != m.PromptField && m.AudioField != m.ImagesField && m.AudioField != m.VideosField &&
		validManifestUpload(m.AudioUpload, m.AudioField)
}

func validManifestUpload(u *ManifestUpload, field string) bool {
	if u == nil {
		return true
	}
	switch u.Encoding {
	case "", "multipart", "json-base64", "json-data-url", "binary":
	default:
		return false
	}
	return field != "" && (u.ResultKind == "" || u.ResultKind == "url" || u.ResultKind == "id") &&
		manifestPath.MatchString(u.Path) && mediaIdentifier.MatchString(u.Field) && selector.MatchString(u.ResultPath)
}

func (m Manifest) validVideos() bool {
	if m.VideosField == "" {
		return m.MinVideos == 0 && m.MaxVideos == 0 && m.VideoUpload == nil
	}
	return mediaIdentifier.MatchString(m.VideosField) && m.VideosField != m.ModelField &&
		m.VideosField != m.PromptField && m.VideosField != m.ImagesField &&
		m.MinVideos >= 0 && m.MaxVideos > 0 && m.MaxVideos <= 4 && m.MinVideos <= m.MaxVideos &&
		validManifestUpload(m.VideoUpload, m.VideosField)
}

func (m Manifest) ReadsVideoFiles() bool {
	return m.VideosField != "" && (m.VideoUpload != nil || m.SubmitEncoding == "multipart")
}

func (c CustomMedia) validManifest() bool {
	m := c.Manifest
	if m == nil || !m.Valid() || (m.ImagesField != "") != (c.ImageField != "") ||
		c.ReportsTokenUsage && m.UsagePath == "" {
		return false
	}
	targets := make(map[string]bool, len(c.Parameters))
	for _, p := range c.Parameters {
		if p.Target == m.ModelField || p.Target == m.PromptField || p.Target == m.ImagesField ||
			p.Target == m.VideosField || p.Target == m.AudioField {
			return false
		}
		targets[p.Target] = true
	}
	return m.validSubmitReferences(targets)
}

func (m Manifest) HasGatewayReceipt() bool {
	return m.GatewayReceiptUsesTaskID || m.GatewayReceiptIDPath != ""
}

func (m Manifest) validGatewayReceipt() bool {
	if m.GatewayReceiptIDPath == "" {
		return !m.GatewayReceiptUsesTaskID || m.Poll != nil
	}
	return m.Poll != nil && !m.GatewayReceiptUsesTaskID && m.Bill == nil && selector.MatchString(m.GatewayReceiptIDPath)
}
