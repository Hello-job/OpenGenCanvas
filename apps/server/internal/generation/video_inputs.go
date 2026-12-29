package generation

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/url"
	"reflect"
	"strings"
	"time"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/outbound"
)

func equalVideoIDs(a, b []string) bool {
	if len(a) == 0 && len(b) == 0 {
		return true
	}
	return reflect.DeepEqual(a, b)
}
func validInputBase(raw string) bool {
	u, e := url.Parse(raw)
	if e != nil || u.Path != "" && u.Path != "/" || u.RawQuery != "" || u.Fragment != "" {
		return false
	}
	_, e = outbound.ValidateURL(raw)
	return e == nil
}

// A relay cannot fetch a loopback URL. Only use its temporary upload
// endpoint for reviewed, built-in adapters on a local installation.
func localRelayInput(base string, conn models.RuntimeConnection, upstream string, manifest *models.Manifest) bool {
	if manifest != nil || conn.Provider != "apimart" || !models.UsesAPIMartBilling(conn.Provider, conn.BaseURL) ||
		(upstream != "seedance-2.5" && upstream != "wan2.7-videoedit") {
		return false
	}
	u, err := url.Parse(base)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.User != nil ||
		u.RawQuery != "" || u.Fragment != "" || (u.Path != "" && u.Path != "/") {
		return false
	}
	return u.Hostname() == "localhost" || u.Hostname() == "127.0.0.1" || u.Hostname() == "::1"
}

// This token authorizes one already-owned input of one accepted task, with a bounded lifetime.
// It is unrelated to the provider API key and is not persisted in browser state or task JSON.
func (s *Service) videoInputURL(task Task, base, assetID string) (string, error) {
	raw, e := s.Models.SealExecution("video-input:"+task.ID+":"+assetID, time.Now().UTC().Add(24*time.Hour).Unix())
	if e != nil {
		return "", e
	}
	return strings.TrimRight(base, "/") + "/api/v1/generation-inputs/" + task.ID + "/" + assetID + "?token=" + base64.RawURLEncoding.EncodeToString(raw), nil
}

func (s *Service) VideoInput(ctx context.Context, taskID, assetID, token string) (Asset, error) {
	if !validID(taskID) || !validID(assetID) || len(token) > 1000 {
		return Asset{}, ErrNotFound
	}
	raw, e := base64.RawURLEncoding.DecodeString(token)
	if e != nil {
		return Asset{}, ErrNotFound
	}
	var expires int64
	if e = s.Models.OpenExecution("video-input:"+taskID+":"+assetID, raw, &expires); e != nil || expires < time.Now().Unix() || expires > time.Now().Add(24*time.Hour+time.Minute).Unix() {
		return Asset{}, ErrNotFound
	}
	var task Task
	if e = s.DB.ORM.WithContext(ctx).First(&task, "id = ? AND kind = ?", taskID, "video").Error; e != nil {
		return Asset{}, ErrNotFound
	}
	var ids []string
	if json.Unmarshal([]byte(task.InputVideosJSON), &ids) != nil {
		return Asset{}, ErrNotFound
	}
	for _, id := range ids {
		if id == assetID {
			return s.frozenAsset(ctx, task.ScopeID, "video", assetID)
		}
	}
	if task.UpstreamModel == "seedance-2.5" && json.Unmarshal([]byte(task.InputAudioJSON), &ids) == nil &&
		len(ids) == 1 && ids[0] == assetID {
		return assets.ScopedAudioReference(s.DB.ORM.WithContext(ctx), assetID, task.ScopeID)
	}
	return Asset{}, ErrNotFound
}

func (s *Service) protocolReferences(
	ctx, callCtx context.Context, task Task, saved runtimeSnapshot, inputIDs []string, uploadImages bool,
) ([]string, []string, string) {
	images := []string{}
	for _, id := range inputIDs {
		data, mime, code := s.referencePixels(ctx, task, id)
		if code != "" {
			return nil, nil, code
		}
		if saved.ImageOperation != nil {
			var err error
			data, err = prepareOperationImage(data, *saved.ImageOperation)
			if err != nil {
				return nil, nil, "invalid_image_asset"
			}
			mime = "image/png"
		}
		if uploadImages {
			uploaded, err := s.Upstream.UploadProtocolImage(callCtx,
				saved.connection(), data, mime, saved.Protocol.Manifest)
			if err != nil {
				return nil, nil, errorCode(err)
			}
			images = append(images, uploaded)
		} else {
			images = append(images, "data:"+mime+";base64,"+base64.StdEncoding.EncodeToString(data))
		}
	}
	videos, code := s.protocolVideos(ctx, callCtx, task, saved)
	if code != "" {
		return nil, nil, code
	}
	return images, videos, ""
}

func (s *Service) protocolVideos(ctx, callCtx context.Context, task Task, saved runtimeSnapshot) ([]string, string) {
	var ids []string
	videos := []string{}
	if task.InputVideosJSON != "" && json.Unmarshal([]byte(task.InputVideosJSON), &ids) != nil {
		return nil, "invalid_image_generation"
	}
	m := saved.Protocol.Manifest
	for _, id := range ids {
		if m != nil && m.ReadsVideoFiles() ||
			localRelayInput(saved.InputBaseURL, saved.connection(), task.UpstreamModel, m) {
			value, code := s.protocolVideoFile(ctx, callCtx, task, saved, id)
			if code != "" {
				return nil, code
			}
			videos = append(videos, value)
			continue
		}
		link, err := s.videoInputURL(task, saved.InputBaseURL, id)
		if err != nil {
			return nil, "video_input_delivery_unavailable"
		}
		videos = append(videos, link)
	}
	return videos, ""
}

func (s *Service) protocolVideoFile(ctx, callCtx context.Context, task Task, saved runtimeSnapshot,
	id string) (string, string) {
	m := saved.Protocol.Manifest
	limit := apimart.ManifestFileLimit
	if m == nil {
		limit = apimart.RelayVideoLimit
	}
	a, err := s.frozenAsset(ctx, task.ScopeID, "video", id)
	if err != nil || a.ByteSize <= 0 || a.ByteSize > int64(limit) {
		return "", "invalid_video_asset"
	}
	data, err := s.Storage.ReadObject(ctx, a.StorageProfileID, a.StorageKey)
	if err != nil || len(data) == 0 || len(data) > limit {
		return "", "invalid_video_asset"
	}
	if m == nil {
		return s.stageRelayInput(callCtx, saved, data, a.ContentType, false)
	}
	if m.VideoUpload != nil {
		reference, err := s.Upstream.UploadManifestVideo(callCtx, saved.connection(), data, a.ContentType, *m)
		if err != nil {
			return "", errorCode(err)
		}
		return reference, ""
	}
	return "data:" + a.ContentType + ";base64," + base64.StdEncoding.EncodeToString(data), ""
}

func (s *Service) stageRelayInput(
	ctx context.Context, saved runtimeSnapshot, data []byte, mime string, audio bool) (string, string) {
	value, err := s.Upstream.UploadVideoInput(ctx, saved.connection(), data, mime, audio)
	if err != nil {
		return "", errorCode(err)
	}
	return value, ""
}

func (s *Service) validateVideoReferences(
	tx *gorm.DB, scopeID string, ids []string, manifest *models.Manifest, local bool) error {
	if len(ids) == 0 {
		return nil
	}
	files := manifest != nil && manifest.ReadsVideoFiles()
	if !files && !local && !validInputBase(s.InputBaseURL) {
		return ErrVideoInputDelivery
	}
	var total int64
	for _, id := range ids {
		var video Asset
		if err := tx.Table("video_assets").Where("id=? AND scope_id=?", id, scopeID).Take(&video).Error; err != nil {
			return ErrInvalid
		}
		if local && (video.ByteSize <= 0 || video.ByteSize > apimart.RelayVideoLimit ||
			video.ContentType != "video/mp4" && video.ContentType != "video/quicktime") {
			return ErrInvalid
		}
		if video.ByteSize > 100*1024*1024 || files && !validManifestVideoFile(video) {
			return ErrInvalid
		}
		total += video.ByteSize
	}
	if files && total > apimart.ManifestBodyLimit {
		return ErrInvalid
	}
	return nil
}

func validManifestVideoFile(a Asset) bool {
	return a.ByteSize > 0 && a.ByteSize <= apimart.ManifestFileLimit &&
		(a.ContentType == "video/mp4" || a.ContentType == "video/webm" || a.ContentType == "video/quicktime")
}

func (s *Service) protocolAudio(ctx, callCtx context.Context, task Task, saved runtimeSnapshot) (string, string) {
	if task.InputAudioJSON == "" || task.InputAudioJSON == "[]" {
		return "", ""
	}
	var ids []string
	m := saved.Protocol.Manifest
	if json.Unmarshal([]byte(task.InputAudioJSON), &ids) != nil || len(ids) != 1 {
		return "", "invalid_audio_asset"
	}
	local := task.UpstreamModel == "seedance-2.5" &&
		localRelayInput(saved.InputBaseURL, saved.connection(), task.UpstreamModel, m)
	if !local && m == nil && saved.Provider == "apimart" && task.UpstreamModel == "seedance-2.5" {
		if !validInputBase(saved.InputBaseURL) {
			return "", "video_input_delivery_unavailable"
		}
		url, err := s.videoInputURL(task, saved.InputBaseURL, ids[0])
		if err != nil {
			return "", "video_input_delivery_unavailable"
		}
		return url, ""
	}
	if !local && (m == nil || m.AudioField == "") {
		return "", "invalid_audio_asset"
	}
	a, err := assets.ScopedAudioReference(s.DB.ORM.WithContext(ctx), ids[0], task.ScopeID)
	if err != nil {
		return "", "invalid_audio_asset"
	}
	data, err := s.Storage.ReadObject(ctx, a.StorageProfileID, a.StorageKey)
	if err != nil || len(data) == 0 || len(data) > assets.AudioReferenceBytes {
		return "", "invalid_audio_asset"
	}
	if local {
		return s.stageRelayInput(callCtx, saved, data, a.ContentType, true)
	}
	if m.AudioUpload != nil {
		reference, err := s.Upstream.UploadManifestAudio(callCtx, saved.connection(), data, a.ContentType, *m)
		if err != nil {
			return "", errorCode(err)
		}
		return reference, ""
	}
	return "data:" + a.ContentType + ";base64," + base64.StdEncoding.EncodeToString(data), ""
}
