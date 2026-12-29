package agent

import (
	"context"
	"database/sql"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/riverqueue/river"
	"gorm.io/gorm"

	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storefront"
)

type TrialInput struct {
	ToolProbe         bool               `json:"toolProbe,omitempty"`
	Draft             *models.ModelInput `json:"draft,omitempty"`
	DraftRate         *string            `json:"draftRate,omitempty"`
	RequestID         string             `json:"requestId"`
	ModelVersion      int64              `json:"modelVersion"`
	ConnectionVersion int64              `json:"connectionVersion"`
	PersonalDebit     bool               `json:"personalDebit"`
	Limit             string             `json:"limit"`
	Prompt            string             `json:"prompt"`
	Parameters        map[string]any     `json:"parameters"`
	Images            []string           `json:"images,omitempty"`
	Videos            []string           `json:"videos,omitempty"`
	VoiceID           string             `json:"voiceId,omitempty"`
}

type modelTrial struct {
	ID, ActorID, RequestID, InputHash, ModelID, ConnectionID, Kind, UpstreamModel, BusinessID, Status string
	ModelVersion, ConnectionVersion, Authorized                                                       int64
	TaskID                                                                                            *string
	EncryptedInput, EncryptedOutput                                                                   []byte
	CreatedAt, UpdatedAt                                                                              time.Time
}

func (modelTrial) TableName() string { return "admin_model_trials" }

type TrialView struct {
	ID                string                `json:"id"`
	RequestID         string                `json:"requestId"`
	ModelVersion      int64                 `json:"modelVersion"`
	ConnectionVersion int64                 `json:"connectionVersion"`
	Kind              string                `json:"kind"`
	UpstreamModel     string                `json:"upstreamModel"`
	Status            string                `json:"status"`
	Error             string                `json:"error,omitempty"`
	Limit             int64                 `json:"limit,string"`
	CreatedAt         time.Time             `json:"createdAt"`
	Text              string                `json:"text,omitempty"`
	Assets            []string              `json:"assets"`
	Billing           credits.ExecutionView `json:"billing"`
}

func trialAdmin(tx *gorm.DB, actor string) error {
	var n int64
	if err := tx.Table("users").Where("id=? AND role='admin' AND NOT disabled", actor).Count(&n).Error; err != nil {
		return err
	}
	if n != 1 {
		return credits.ErrForbidden
	}
	return nil
}

func (s *Service) StartTrial(ctx context.Context, actor, model string, in TrialInput) (TrialView, error) {
	var row modelTrial
	limit, err := trialLimit(model, in)
	if err != nil {
		return TrialView{}, err
	}
	h := hash([]any{actor, model, in})
	err = credits.Admission(ctx, s.DB, func(tx *gorm.DB, sqlTx *sql.Tx) error {
		if err := trialAdmin(tx, actor); err != nil {
			return err
		}
		if err := platform.LockUser(tx, actor); err != nil {
			return err
		}
		err := tx.Where("actor_id=? AND request_id=?", actor, in.RequestID).Take(&row).Error
		if err == nil {
			if row.InputHash != h {
				return ErrConflict
			}
			return nil
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		row = modelTrial{ID: id(), ActorID: actor, RequestID: in.RequestID, InputHash: h,
			ModelVersion: in.ModelVersion, ConnectionVersion: in.ConnectionVersion, Authorized: limit}
		return s.acceptModelTrial(tx, sqlTx, &row, model, in)
	})
	if err != nil {
		return TrialView{}, err
	}
	var out TrialView
	err = s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Take(&row, "id=?", row.ID).Error; err != nil {
			return err
		}
		var projectionErr error
		out, projectionErr = s.trialView(tx, row)
		return projectionErr
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	return out, err
}

func trialLimit(model string, in TrialInput) (int64, error) {
	limit, err := strconv.ParseInt(in.Limit, 10, 64)
	if err != nil || limit < 0 || limit > credits.MaxAmount || strconv.FormatInt(limit, 10) != in.Limit ||
		!in.PersonalDebit || !validID(in.RequestID) || strings.TrimSpace(in.Prompt) == "" || len(in.Prompt) > 16384 {
		return 0, ErrInvalid
	}
	if model == "" {
		if in.Draft == nil || in.DraftRate == nil || in.ModelVersion != 0 {
			return 0, ErrInvalid
		}
	} else if !validID(model) || in.Draft != nil || in.DraftRate != nil {
		return 0, ErrInvalid
	}
	return limit, nil
}

func (s *Service) acceptModelTrial(tx *gorm.DB, sqlTx *sql.Tx, row *modelTrial, model string, in TrialInput) error {
	if err := scope.EnsurePersonal(tx, row.ActorID); err != nil {
		return err
	}
	ctx, d, err := s.authorizeModelTrial(tx, row.ActorID, model, in)
	if err != nil {
		return err
	}
	tx = tx.WithContext(ctx)
	row.ModelID, row.ConnectionID, row.Kind = d.ID, d.ConnectionID, d.Kind
	if d.Kind != "chat" && in.ToolProbe {
		return ErrInvalid
	}
	if d.Kind == "chat" {
		err = s.queueTrialChat(ctx, tx, sqlTx, row, d, in)
	} else {
		err = s.queueTrialMedia(ctx, tx, sqlTx, row, d, in)
	}
	if err != nil {
		return err
	}
	if err = saveTrial(tx, row); err != nil {
		return err
	}
	if model == "" {
		return s.Models.WithDB(tx).ArchiveModel(ctx, d.ID, d.ChannelVersion)
	}
	return nil
}

func (s *Service) authorizeModelTrial(tx *gorm.DB, actor, model string, in TrialInput) (
	context.Context, models.PricingDefinition, error,
) {
	if model != "" {
		return s.Models.AuthorizeTrial(tx, actor, model, in.ModelVersion, in.ConnectionVersion)
	}
	ctx, d, err := s.Models.NewDraftTrial(tx, actor, *in.Draft, in.ConnectionVersion)
	if err == nil {
		err = credits.PublishDraftTrialPriceTx(tx.WithContext(ctx), actor, d, *in.DraftRate)
	}
	return ctx, d, err
}

func saveTrial(tx *gorm.DB, row *modelTrial) error {
	charge, err := credits.TrialBillingTx(tx, row.ActorID, row.BusinessID)
	if err != nil {
		return err
	}
	if charge.Amount == nil {
		return credits.ErrPricing
	}
	n, err := strconv.ParseInt(*charge.Amount, 10, 64)
	if err != nil || n > row.Authorized {
		return ErrTrialLimit
	}
	return tx.Create(row).Error
}

var ErrTrialLimit = errors.New("trial_limit_exceeded")

func (s *Service) queueTrialMedia(ctx context.Context, tx *gorm.DB, sqlTx *sql.Tx, row *modelTrial,
	d models.PricingDefinition, in TrialInput) error {
	if s.Media == nil {
		return ErrUnavailable
	}
	var n int64
	if err := tx.Model(&generation.Task{}).Where("user_id=? AND request_id=?", row.ActorID, in.RequestID).
		Count(&n).Error; err != nil {
		return err
	}
	if n != 0 {
		return ErrConflict
	}
	if row.ModelVersion == 0 {
		parameters := make(map[string]any, len(d.Fields))
		for _, f := range d.Fields {
			parameters[f.Key] = f.Default
		}
		for k, v := range in.Parameters {
			parameters[k] = v
		}
		in.Parameters = parameters
	}
	t, err := s.Media.TrialTx(ctx, tx, sqlTx, row.ActorID, d, in.RequestID,
		in.Prompt, in.VoiceID, in.Parameters, in.Images, in.Videos)
	if err != nil {
		return err
	}
	row.TaskID, row.BusinessID, row.UpstreamModel, row.Status = &t.ID, "media:"+t.ID, t.UpstreamModel, "media"
	return nil
}

func (s *Service) queueTrialChat(ctx context.Context, tx *gorm.DB, sqlTx *sql.Tx, row *modelTrial,
	d models.PricingDefinition, in TrialInput) error {
	if s.Queue == nil {
		return ErrUnavailable
	}
	if len(in.Parameters)+len(in.Videos) != 0 || in.VoiceID != "" ||
		(len(in.Images) > 0 || in.ToolProbe) && row.ModelVersion != 0 {
		return ErrInvalid
	}
	ex, err := s.Models.WithDB(tx).ResolveChat(ctx, d.ID, d.Revision)
	if err != nil {
		return err
	}
	cfg := ex.Config
	if cfg.ContextWindow == nil || cfg.MaxOutputTokens == nil {
		return ErrInvalid
	}
	image, err := s.trialImage(ctx, row.ActorID, cfg, in.Images, in.ToolProbe)
	if err != nil {
		return err
	}
	output := cfg.OutputLimit(256)
	input := len(in.Prompt) + 128
	if image != "" {
		input += 4096
	}
	if in.ToolProbe {
		input += 256
	}
	if input+output > *cfg.ContextWindow {
		return ErrInvalid
	}
	setting, err := platform.Read(tx)
	if err != nil {
		return err
	}
	if err = platform.Rate(tx, row.ActorID, "task-create", setting.Policy.Request.TaskCreatePerMinute); err != nil {
		return err
	}
	snap := snapshot{Provider: ex.Runtime.Provider,
		BaseURL: ex.Runtime.BaseURL, APIKey: ex.Runtime.APIKey, Headers: ex.Runtime.Headers,
		UpstreamModel: ex.UpstreamModel, Config: cfg, NewAPIReceipts: ex.Runtime.NewAPIReceipts,
		Timeout: ex.Runtime.RequestTimeoutSeconds, Concurrency: ex.Runtime.ConcurrencyLimit}
	row.UpstreamModel, row.Status, row.BusinessID = ex.UpstreamModel, "queued", "trial:"+row.ID
	chat := trialChat{Snapshot: snap, Prompt: in.Prompt, Output: output, Image: image, ToolProbe: in.ToolProbe}
	row.EncryptedInput, err = s.Models.SealExecution("trial:"+row.ID, chat)
	if err != nil {
		return err
	}
	_, err = credits.BeginExecutionTx(tx, credits.ExecutionInput{BusinessID: row.BusinessID, ActorID: row.ActorID,
		ScopeID: scope.PersonalID(row.ActorID), InputHash: row.InputHash, ModelID: d.ID, ModelName: d.Name,
		TemplateRevision: d.Revision, Kind: "chat", Action: "inference", Prompt: in.Prompt,
		InputLimit: int64(input), OutputLimit: int64(output),
		Route: storefront.RouteSelection{UpstreamModel: ex.UpstreamModel}})
	if err != nil {
		return err
	}
	_, err = s.Queue.InsertTx(ctx, sqlTx, trialArgs{row.ID}, &river.InsertOpts{Queue: "agents", MaxAttempts: 100})
	return err
}

func (s *Service) trialImage(
	ctx context.Context, actor string, cfg models.ChatConfig, ids []string, toolProbe bool,
) (string, error) {
	if cfg.CompatibilityProfile == "gemini-native-v1" && (len(ids) > 0 || toolProbe) {
		return "", ErrInvalid
	}
	if len(ids) == 0 {
		return "", nil
	}
	if len(ids) != 1 || !validID(ids[0]) || cfg.ImageLimit() == 0 {
		return "", ErrInvalid
	}
	return s.visionPixels(ctx, actor, ids[0])
}

func (s *Service) Trials(ctx context.Context, actor, model string) ([]TrialView, error) {
	if model != "" && !validID(model) {
		return nil, ErrInvalid
	}
	var out []TrialView
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var projectionErr error
		out, projectionErr = s.trialList(tx, actor, model)
		return projectionErr
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	return out, err
}

func (s *Service) trialList(tx *gorm.DB, actor, model string) ([]TrialView, error) {
	if err := trialAdmin(tx, actor); err != nil {
		return nil, err
	}
	var rows []modelTrial
	q := tx.Omit("encrypted_input").Where("actor_id=?", actor)
	if model == "" {
		q = q.Where("model_version=0")
	} else {
		q = q.Where("model_id=? AND model_version>0", model)
	}
	if err := q.
		Order("created_at DESC,id DESC").Limit(30).Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]TrialView, 0, len(rows))
	for _, r := range rows {
		v, err := s.trialView(tx, r)
		if err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, nil
}
func (s *Service) trialView(tx *gorm.DB, r modelTrial) (TrialView, error) {
	v := TrialView{ID: r.ID, RequestID: r.RequestID, CreatedAt: r.CreatedAt, ModelVersion: r.ModelVersion,
		ConnectionVersion: r.ConnectionVersion, Kind: r.Kind, UpstreamModel: r.UpstreamModel, Limit: r.Authorized,
		Status: r.Status, Assets: []string{}}
	var err error
	v.Billing, err = credits.TrialBillingTx(tx, r.ActorID, r.BusinessID)
	if err != nil {
		return v, err
	}
	if r.TaskID != nil {
		if s.Media == nil {
			return v, ErrUnavailable
		}
		t, err := s.Media.GetTx(tx, r.ActorID, *r.TaskID)
		if err != nil {
			return v, err
		}
		v.Status, v.Error = t.Status, t.ErrorCode
		for _, o := range t.Outputs {
			v.Assets = append(v.Assets, o.Asset.URL)
		}
		for _, o := range t.AudioOutputs {
			v.Assets = append(v.Assets, o.Asset.URL)
		}
		if len(v.Assets) == 0 && t.Result != nil {
			v.Assets = append(v.Assets, t.Result.URL)
		}
	} else if len(r.EncryptedOutput) > 0 {
		err = s.Models.OpenExecution("trial-output:"+r.ID, r.EncryptedOutput, &v.Text)
	}
	return v, err
}
