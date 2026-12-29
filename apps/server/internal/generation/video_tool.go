package generation

import (
	"context"
	"database/sql"
	"encoding/base64"
	"errors"
	"opengencanvas.local/server/internal/credits"
	"time"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/scope"
)

const VideoToolSource = "video-generator"

// VideoToolInput cannot grant canvas access or choose provider credentials.
type VideoToolInput struct {
	VideoMode          string         `json:"videoMode,omitempty"`
	Retake             *VideoRetake   `json:"retake,omitempty"`
	ScopeID            string         `json:"scopeId"`
	RequestID          string         `json:"requestId"`
	ModelID            string         `json:"modelId"`
	TemplateRevision   string         `json:"templateRevision"`
	Prompt             string         `json:"prompt"`
	Parameters         map[string]any `json:"parameters"`
	InputAssetIDs      []string       `json:"inputAssetIds"`
	InputVideoAssetIDs []string       `json:"inputVideoAssetIds"`
	InputAudioAssetIDs []string       `json:"inputAudioAssetIds,omitempty"`
}

func (s *Service) CreateToolVideo(ctx context.Context, user string, input VideoToolInput) (Task, error) {
	if input.ScopeID == "" || s.Queue == nil {
		return Task{}, ErrInvalid
	}
	in := Input{toolVideo: true, VideoMode: input.VideoMode, retake: input.Retake,
		ScopeID: input.ScopeID, RequestID: input.RequestID,
		ModelID: input.ModelID, TemplateRevision: input.TemplateRevision, Prompt: input.Prompt,
		Parameters: input.Parameters, InputAssetIDs: input.InputAssetIDs,
		InputVideoAssetIDs: input.InputVideoAssetIDs, InputAudioAssetIDs: input.InputAudioAssetIDs}
	return s.submitToolVideo(ctx, user, in)
}

func (s *Service) submitToolVideo(ctx context.Context, user string, in Input) (Task, error) {
	var out Task
	err := credits.Admission(ctx, s.DB, func(tx *gorm.DB, sqlTx *sql.Tx) error {
		task, err := s.createTx(ctx, tx, sqlTx, user, in, "video")
		if err != nil {
			return err
		}
		rows, err := s.views(tx, user, []Task{task})
		if err == nil {
			out = rows[0]
		}
		return err
	})
	return out, err
}

// Request lookup is read-only, including after an unknown submission response.
func (s *Service) ToolVideoRequest(ctx context.Context, user, scopeID, requestID string) (Task, error) {
	if !validID(requestID) {
		return Task{}, ErrInvalid
	}
	return s.readToolVideo(ctx, user, scopeID, VideoToolSource, "user_id=? AND request_id=?", user, requestID)
}

func (s *Service) ToolVideo(ctx context.Context, user, scopeID, id string) (Task, error) {
	if !validID(id) {
		return Task{}, ErrInvalid
	}
	return s.readToolVideo(ctx, user, scopeID, VideoToolSource, "id=?", id)
}

func (s *Service) readToolVideo(
	ctx context.Context, user, scopeID, source, condition string, args ...any,
) (Task, error) {
	var out Task
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, err := scope.Resolve(tx, user, scopeID, scope.Read); err != nil {
			return err
		}
		var row Task
		err := tx.Where("scope_id=? AND source=? AND kind='video'", scopeID, source).
			Where(condition, args...).First(&row).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		rows, err := s.views(tx, user, []Task{row})
		if err == nil {
			out = rows[0]
		}
		return err
	})
	return out, err
}

func (s *Service) ToolVideos(ctx context.Context, user string, in ImageToolQuery) (ImageToolPage, error) {
	return s.listToolVideos(ctx, user, in, VideoToolSource)
}

func (s *Service) listToolVideos(
	ctx context.Context, user string, in ImageToolQuery, source string,
) (ImageToolPage, error) {
	page := ImageToolPage{Tasks: []Task{}}
	if in.ScopeID == "" || len(in.Search) > 300 || len(in.Cursor) > 300 {
		return page, ErrInvalid
	}
	before, beforeID, err := parseToolCursor(in.Cursor)
	if err != nil {
		return page, err
	}
	if in.Status != "" && in.Status != "active" && in.Status != "succeeded" &&
		in.Status != "failed" && in.Status != "uncertain" {
		return page, ErrInvalid
	}
	err = s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if in.ScopeID == scope.PersonalID(user) {
			if err := scope.EnsurePersonal(tx, user); err != nil {
				return err
			}
		}
		if _, err := scope.Resolve(tx, user, in.ScopeID, scope.Read); err != nil {
			return err
		}
		q := tx.Where("scope_id=? AND source=? AND kind='video'", in.ScopeID, source)
		if beforeID != "" {
			q = q.Where("created_at<? OR (created_at=? AND id<?)", before, before, beforeID)
		}
		if in.Search != "" {
			q = q.Where("strpos(lower(prompt),lower(?))>0 OR strpos(lower(model_name),lower(?))>0",
				in.Search, in.Search)
		}
		if in.Status == "active" {
			q = q.Where("status IN ?", active)
		} else if in.Status != "" {
			q = q.Where("status=?", in.Status)
		}
		rows := []Task{}
		if err := q.Order("created_at DESC,id DESC").Limit(25).Find(&rows).Error; err != nil {
			return err
		}
		if len(rows) > 24 {
			last := rows[23]
			value := last.CreatedAt.UTC().Format(time.RFC3339Nano) + "|" + last.ID
			cursor := base64.RawURLEncoding.EncodeToString([]byte(value))
			page.NextCursor, rows = &cursor, rows[:24]
		}
		var err error
		page.Tasks, err = s.views(tx, user, rows)
		return err
	})
	return page, err
}

type VideoToolReuse struct {
	RetakeSource    *Asset  `json:"retakeSource,omitempty"`
	Task            Task    `json:"task"`
	References      []Asset `json:"references"`
	VideoReferences []Asset `json:"videoReferences"`
	AudioReferences []Asset `json:"audioReferences,omitempty"`
}

func (s *Service) ToolVideoInput(ctx context.Context, user, scopeID, id string) (VideoToolReuse, error) {
	out := VideoToolReuse{References: []Asset{}, VideoReferences: []Asset{}}
	var err error
	out.Task, err = s.ToolVideo(ctx, user, scopeID, id)
	if err != nil {
		return out, err
	}
	err = s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, err := scope.Resolve(tx, user, scopeID, scope.Read); err != nil {
			return err
		}
		if out.Task.Retake != nil {
			original, err := loadRetakeAsset(tx, scopeID, out.Task.Retake.SourceAssetID)
			if err != nil {
				return err
			}
			original.URL = "/api/v1/video-assets/" + original.ID
			out.RetakeSource = &original
		}
		for _, group := range []struct {
			kind string
			ids  []string
			to   *[]Asset
		}{
			{"image", out.Task.InputAssetIDs, &out.References},
			{"video", out.Task.InputVideoAssetIDs, &out.VideoReferences},
			{"audio", out.Task.InputAudioAssetIDs, &out.AudioReferences},
		} {
			for _, assetID := range group.ids {
				var asset Asset
				if err := tx.Table(group.kind+"_assets").Where("id=? AND scope_id=?", assetID, scopeID).
					Take(&asset).Error; err != nil {
					if errors.Is(err, gorm.ErrRecordNotFound) {
						return ErrNotFound
					}
					return err
				}
				asset.URL = "/api/v1/" + group.kind + "-assets/" + asset.ID
				*group.to = append(*group.to, asset)
			}
		}
		return nil
	})
	return out, err
}
