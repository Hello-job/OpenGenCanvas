package platform

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/auth"
)

var (
	ErrInvalid   = errors.New("invalid_platform_configuration")
	ErrConflict  = errors.New("platform_configuration_changed")
	ErrForbidden = errors.New("forbidden")
	ErrQuota     = errors.New("resource_quota_exceeded")
	ErrRate      = errors.New("platform_rate_limited")
	ErrCircuit   = errors.New("provider_circuit_open")
)

const (
	CreditBillingShadow   = "shadow"
	CreditBillingEnforced = "enforced"
)

type ResourcePolicy struct {
	AgentImages      int `json:"agentImages"`
	AgentDocuments   int `json:"agentDocuments"`
	AgentDocumentMB  int `json:"agentDocumentMB"`
	AgentDocumentsMB int `json:"agentDocumentsMB"`
	UploadImageMB    int `json:"uploadImageMB"`
	GeneratedImageMB int `json:"generatedImageMB"`
	GeneratedVideoMB int `json:"generatedVideoMB"`
	DailyUploadMB    int `json:"dailyUploadMB"`
	StoredFileMB     int `json:"storedFileMB"`
	AssetCount       int `json:"assetCount"`
	CanvasCount      int `json:"canvasCount"`
}
type TaskPolicy struct {
	ImageWorkers            int `json:"imageWorkers"`
	AgentWorkers            int `json:"agentWorkers"`
	ActiveMedia             int `json:"activeMedia"`
	ActiveAgent             int `json:"activeAgent"`
	QueueTimeoutMinutes     int `json:"queueTimeoutMinutes"`
	ImageTimeoutMinutes     int `json:"imageTimeoutMinutes"`
	VideoTimeoutMinutes     int `json:"videoTimeoutMinutes"`
	AgentRunTimeoutSeconds  int `json:"agentRunTimeoutSeconds"`
	AgentStepTimeoutSeconds int `json:"agentStepTimeoutSeconds"`
	AgentOutputTokens       int `json:"agentOutputTokens"`
	StudioOutputTokens      int `json:"studioOutputTokens"`
	AgentModelCalls         int `json:"agentModelCalls"`
	AgentToolCalls          int `json:"agentToolCalls"`
	AgentMediaRequests      int `json:"agentMediaRequests"`
}
type RequestPolicy struct {
	TaskCreatePerMinute   int `json:"taskCreatePerMinute"`
	UploadPerMinute       int `json:"uploadPerMinute"`
	CanvasCreatePerMinute int `json:"canvasCreatePerMinute"`
	CanvasSavePerMinute   int `json:"canvasSavePerMinute"`
	CircuitFailures       int `json:"circuitFailures"`
	CircuitOpenSeconds    int `json:"circuitOpenSeconds"`
}
type Policy struct {
	Resource          ResourcePolicy `json:"resource"`
	Task              TaskPolicy     `json:"task"`
	Request           RequestPolicy  `json:"request"`
	CreditBillingMode string         `json:"creditBillingMode"`
}
type PolicySetting struct {
	Version   int64     `json:"version"`
	UpdatedAt time.Time `json:"updatedAt"`
	Policy    Policy    `json:"policy"`
}
type Setting struct {
	Key       string `gorm:"primaryKey"`
	Value     string `gorm:"type:jsonb"`
	Version   int64
	UpdatedBy *string
	UpdatedAt time.Time
}

func (Setting) TableName() string { return "platform_settings" }

type Audit struct {
	ID          int64
	SettingKey  string
	Version     int64
	ActorID     string
	PublicValue string `gorm:"type:jsonb"`
	CreatedAt   time.Time
}

func (Audit) TableName() string { return "platform_setting_audits" }

type Service struct{ DB *gorm.DB }

func Defaults() Policy {
	return Policy{
		Resource: ResourcePolicy{AgentImages: 8, AgentDocuments: 10, AgentDocumentMB: 20, AgentDocumentsMB: 50,
			UploadImageMB: 30, GeneratedImageMB: 30, GeneratedVideoMB: 256},
		Task: TaskPolicy{
			ImageWorkers: 4, AgentWorkers: 4, ActiveMedia: 20, ActiveAgent: 20,
			QueueTimeoutMinutes: 60, ImageTimeoutMinutes: 30, VideoTimeoutMinutes: 30,
			AgentRunTimeoutSeconds: 180, AgentStepTimeoutSeconds: 180,
			AgentOutputTokens: 4096, StudioOutputTokens: 32768,
			AgentModelCalls: 16, AgentToolCalls: 32, AgentMediaRequests: 4,
		},
		Request: RequestPolicy{
			TaskCreatePerMinute: 60, UploadPerMinute: 60, CanvasCreatePerMinute: 30, CanvasSavePerMinute: 600,
			CircuitFailures: 5, CircuitOpenSeconds: 60,
		},
		CreditBillingMode: CreditBillingShadow,
	}
}
func between(v, lo, hi int) bool { return v >= lo && v <= hi }

func validateTaskLimits(t TaskPolicy) error {
	for _, v := range []int{t.ImageWorkers, t.AgentWorkers} {
		if !between(v, 1, 32) {
			return ErrInvalid
		}
	}
	for _, v := range []int{t.ActiveMedia, t.ActiveAgent} {
		if !between(v, 1, 1000) {
			return ErrInvalid
		}
	}
	for _, v := range []int{t.QueueTimeoutMinutes, t.ImageTimeoutMinutes, t.VideoTimeoutMinutes} {
		if !between(v, 1, 1440) {
			return ErrInvalid
		}
	}
	if !between(t.AgentRunTimeoutSeconds, 10, 3600) || !between(t.AgentStepTimeoutSeconds, 10, 600) ||
		t.AgentStepTimeoutSeconds > t.AgentRunTimeoutSeconds || !between(t.AgentOutputTokens, 256, 131072) ||
		!between(t.AgentModelCalls, 1, 64) || !between(t.AgentToolCalls, 1, 128) ||
		!between(t.AgentMediaRequests, 1, 32) {
		return ErrInvalid
	}
	if !between(t.StudioOutputTokens, 256, 131072) {
		return ErrInvalid
	}
	return nil
}

func Validate(p Policy) error {
	if p.CreditBillingMode != CreditBillingShadow && p.CreditBillingMode != CreditBillingEnforced {
		return ErrInvalid
	}
	r, t, q := p.Resource, p.Task, p.Request
	if !between(r.AgentImages, 1, 32) || !between(r.AgentDocuments, 1, 32) ||
		!between(r.AgentDocumentMB, 1, 20) || !between(r.AgentDocumentsMB, r.AgentDocumentMB, 640) {
		return ErrInvalid
	}
	if !between(r.UploadImageMB, 1, 30) || !between(r.GeneratedImageMB, 1, 30) || !between(r.GeneratedVideoMB, 1, 256) {
		return ErrInvalid
	}
	for _, v := range []int{r.DailyUploadMB, r.StoredFileMB, r.AssetCount, r.CanvasCount} {
		if !between(v, 0, 1000000000) {
			return ErrInvalid
		}
	}
	if err := validateTaskLimits(t); err != nil {
		return err
	}
	for _, v := range []int{q.TaskCreatePerMinute, q.UploadPerMinute, q.CanvasCreatePerMinute, q.CanvasSavePerMinute} {
		if !between(v, 1, 100000) {
			return ErrInvalid
		}
	}
	if !between(q.CircuitFailures, 0, 100) || !between(q.CircuitOpenSeconds, 1, 3600) {
		return ErrInvalid
	}
	return nil
}
func Read(tx *gorm.DB) (PolicySetting, error) {
	var row Setting
	if e := tx.First(&row, "key = ?", "runtime_policy").Error; e != nil {
		return PolicySetting{}, e
	}
	return decodePolicy(row)
}
func decodePolicy(row Setting) (PolicySetting, error) {
	value := Defaults()
	if json.Unmarshal([]byte(row.Value), &value) != nil {
		return PolicySetting{}, ErrInvalid
	}
	if e := Validate(value); e != nil {
		return PolicySetting{}, e
	}
	return PolicySetting{Version: row.Version, UpdatedAt: row.UpdatedAt, Policy: value}, nil
}
func (s *Service) Get(ctx context.Context) (PolicySetting, error) { return Read(s.DB.WithContext(ctx)) }
func RequireAdmin(tx *gorm.DB, actor string) error {
	var n int64
	if e := tx.Model(&auth.User{}).Where("id = ? AND role = 'admin' AND NOT disabled", actor).Count(&n).Error; e != nil {
		return e
	}
	if n != 1 {
		return ErrForbidden
	}
	return nil
}
func (s *Service) Update(ctx context.Context, actor string, in PolicySetting) (PolicySetting, error) {
	var out PolicySetting
	e := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := RequireAdmin(tx, actor); e != nil {
			return e
		}
		var row Setting
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&row, "key = ?", "runtime_policy").Error; e != nil {
			return e
		}
		if row.Version != in.Version {
			return ErrConflict
		}
		// Older admin clients can still change resource settings without changing billing.
		if in.Policy.CreditBillingMode == "" {
			current, err := decodePolicy(row)
			if err != nil {
				return err
			}
			in.Policy.CreditBillingMode = current.Policy.CreditBillingMode
		}
		if err := Validate(in.Policy); err != nil {
			return err
		}
		data, e := json.Marshal(in.Policy)
		if e != nil {
			return e
		}
		row.Value, row.Version, row.UpdatedBy, row.UpdatedAt = string(data), row.Version+1, &actor, time.Now().UTC()
		if e := tx.Save(&row).Error; e != nil {
			return e
		}
		if e := tx.Create(&Audit{SettingKey: row.Key, Version: row.Version, ActorID: actor, PublicValue: row.Value}).Error; e != nil {
			return e
		}
		out = PolicySetting{Version: row.Version, UpdatedAt: row.UpdatedAt, Policy: in.Policy}
		return nil
	})
	return out, e
}
