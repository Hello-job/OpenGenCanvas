package generation

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"strings"
	"time"

	"github.com/riverqueue/river"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/outbound"
	"opengencanvas.local/server/internal/scope"
)

const (
	mediaCancel  = "cancel"
	mediaRecover = "recover"
	mediaQueue   = "image-reconcile"
)

type MediaTaskAction struct {
	ID                string    `json:"id" gorm:"primaryKey"`
	TaskID            string    `json:"taskId"`
	ActorID           string    `json:"-" gorm:"column:actor_id"`
	Operation         string    `json:"operation"`
	Status            string    `json:"status"`
	Code              string    `json:"code,omitempty"`
	HasEvidence       bool      `json:"-"`
	UpstreamHash      string    `json:"-"`
	EncryptedOverride []byte    `json:"-"`
	RouteAttempt      int       `json:"-"`
	DispatchStarted   bool      `json:"-"`
	Verified          bool      `json:"verified"`
	CreatedAt         time.Time `json:"createdAt"`
	UpdatedAt         time.Time `json:"updatedAt"`
}

type AdminMediaTaskAction struct {
	MediaTaskAction
	RequestedBy string `json:"requestedBy"`
	HasEvidence bool   `json:"hasEvidence"`
}

type VideoRecoveryInput struct {
	videoOnly      bool
	TaskID         string `json:"taskId"`
	UpstreamTaskID string `json:"upstreamTaskId,omitempty"`
	ResultURL      string `json:"resultUrl,omitempty"`
	Evidence       string `json:"evidence,omitempty"`
}

type mediaOverride struct {
	UpstreamTaskID string
	ResultURL      string
	Evidence       string
}

func (a MediaTaskAction) active() bool { return a.Status == "queued" || a.Status == "checking" }

func (s *Service) RequestMediaCancel(ctx context.Context, actor, id string) (MediaTaskAction, error) {
	return s.requestMediaAction(ctx, actor, mediaCancel, VideoRecoveryInput{TaskID: id}, false)
}

func (s *Service) RequestVideoRecovery(ctx context.Context, actor, id string) (MediaTaskAction, error) {
	return s.requestMediaAction(ctx, actor, mediaRecover, VideoRecoveryInput{TaskID: id, videoOnly: true}, false)
}

func (s *Service) RequestMediaRecovery(ctx context.Context, actor, id string) (MediaTaskAction, error) {
	return s.requestMediaAction(ctx, actor, mediaRecover, VideoRecoveryInput{TaskID: id}, false)
}

func (s *Service) RequestAdminMediaRecovery(
	ctx context.Context, actor string, in VideoRecoveryInput,
) (MediaTaskAction, error) {
	return s.requestMediaAction(ctx, actor, mediaRecover, in, true)
}

// RequestAdminVideoRecovery is called by the admin-only HTTP route. The
// proof note and operator-supplied URL are never returned by task reads.
func (s *Service) RequestAdminVideoRecovery(
	ctx context.Context, actor string, in VideoRecoveryInput,
) (MediaTaskAction, error) {
	in.videoOnly = true
	return s.requestMediaAction(ctx, actor, mediaRecover, in, true)
}

func (s *Service) AdminMediaActions(ctx context.Context, id string) ([]AdminMediaTaskAction, error) {
	if !validID(id) {
		return nil, ErrNotFound
	}
	var task Task
	db := s.DB.ORM.WithContext(ctx)
	if err := db.Select("id").Take(&task, "id=?", id).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	var rows []MediaTaskAction
	err := db.Select("id", "task_id", "actor_id", "operation", "status", "code", "has_evidence",
		"verified", "created_at", "updated_at").Where("task_id=?", id).
		Order("created_at DESC,id DESC").Limit(50).Find(&rows).Error
	if err != nil {
		return nil, err
	}
	out := make([]AdminMediaTaskAction, 0, len(rows))
	for _, row := range rows {
		out = append(out, AdminMediaTaskAction{
			MediaTaskAction: row, RequestedBy: row.ActorID, HasEvidence: row.HasEvidence,
		})
	}
	return out, nil
}

func (s *Service) requestMediaAction(
	ctx context.Context, actor, operation string, in VideoRecoveryInput, admin bool,
) (MediaTaskAction, error) {
	action := MediaTaskAction{}
	if !validID(in.TaskID) {
		return action, ErrNotFound
	}
	if s.Queue == nil {
		return action, ErrInvalid
	}
	in.Evidence = strings.TrimSpace(in.Evidence)
	if err := validateMediaOverride(in); err != nil {
		return action, err
	}
	err := s.DB.Transaction(ctx, func(tx *gorm.DB, sqlTx *sql.Tx) error {
		task, err := lockMediaActionTask(tx, actor, in.TaskID, admin)
		if err != nil {
			return err
		}
		if in.videoOnly && task.Kind != "video" {
			return ErrNotFound
		}
		prior, err := latestMediaAction(tx, task.ID)
		if err != nil {
			return err
		}
		if prior.replays(operation) {
			if prior.Operation != operation || in.hasOverride() {
				return ErrConflict
			}
			action = prior
			return nil
		}
		if err = s.validateMediaAction(tx, task, operation, in); err != nil {
			return err
		}
		action, err = s.prepareMediaAction(tx, task, actor, operation, in)
		if err != nil {
			return err
		}
		return s.insertMediaAction(ctx, tx, sqlTx, &action)
	})
	return action, err
}

func (a MediaTaskAction) replays(operation string) bool {
	return a.active() || a.Operation == operation && (a.Status == "confirmed" || a.Status == "completed")
}

func (in VideoRecoveryInput) hasOverride() bool {
	return in.UpstreamTaskID != "" || in.ResultURL != ""
}

func (s *Service) prepareMediaAction(
	tx *gorm.DB, task Task, actor, operation string, in VideoRecoveryInput,
) (MediaTaskAction, error) {
	action := MediaTaskAction{ID: newID(), TaskID: task.ID, ActorID: actor,
		Operation: operation, Status: "queued", RouteAttempt: task.RouteAttempt, HasEvidence: in.Evidence != ""}
	if in.UpstreamTaskID != "" {
		digest := sha256.Sum256([]byte(task.ConnectionID + ":" + in.UpstreamTaskID))
		action.UpstreamHash = hex.EncodeToString(digest[:])
	}
	if in.hasOverride() || action.HasEvidence {
		var err error
		action.EncryptedOverride, err = s.Models.SealExecution(action.ID+":media-recovery", mediaOverride{
			UpstreamTaskID: in.UpstreamTaskID, ResultURL: in.ResultURL, Evidence: in.Evidence,
		})
		if err != nil {
			return action, err
		}
	}
	if operation != mediaCancel {
		return action, nil
	}
	if task.Status == "queued" {
		action.Status, action.Verified = "confirmed", true
		return action, finishLockedTask(tx, task, "failed", "generation_cancelled", "failed", nil)
	}
	var dispatched bool
	if err := tx.Model(&MediaTaskAction{}).Select("true").Where(
		"task_id=? AND operation=? AND route_attempt=? AND dispatch_started", task.ID, mediaCancel, task.RouteAttempt,
	).Limit(1).Scan(&dispatched).Error; err != nil {
		return action, err
	}
	if dispatched {
		// A second check may continue polling but must not re-send the mutation.
		action.Status, action.DispatchStarted = "checking", true
	}
	return action, nil
}

func (s *Service) insertMediaAction(ctx context.Context, tx *gorm.DB, sqlTx *sql.Tx, action *MediaTaskAction) error {
	insert := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(action)
	if insert.Error != nil {
		return insert.Error
	}
	if insert.RowsAffected == 0 {
		return ErrConflict
	}
	if action.Status == "confirmed" {
		return nil
	}
	_, err := s.Queue.InsertTx(ctx, sqlTx, mediaActionArgs{ActionID: action.ID},
		&river.InsertOpts{Queue: mediaQueue, MaxAttempts: 1000})
	return err
}

func lockMediaActionTask(tx *gorm.DB, actor, id string, admin bool) (Task, error) {
	var task Task
	if !admin {
		p, err := scope.Resource(tx, actor, "image_tasks", id, scope.Write)
		if err != nil {
			return task, err
		}
		tx = tx.Where("scope_id=? AND user_id=?", p.ID, actor)
	}
	err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Take(&task, "id=?", id).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return task, ErrNotFound
	}
	return task, err
}

func validateMediaOverride(in VideoRecoveryInput) error {
	if len(in.Evidence) > 1000 || strings.Contains(in.Evidence, "://") ||
		in.UpstreamTaskID != "" && !apimart.ValidTaskID(in.UpstreamTaskID) {
		return ErrInvalid
	}
	if (in.UpstreamTaskID != "" || in.ResultURL != "") && in.Evidence == "" {
		return ErrInvalid
	}
	if in.UpstreamTaskID != "" && in.ResultURL != "" {
		return ErrInvalid
	}
	if in.ResultURL != "" {
		if len(in.ResultURL) > 4096 || strings.TrimSpace(in.ResultURL) != in.ResultURL {
			return ErrInvalid
		}
		if _, err := outbound.ValidateURL(in.ResultURL); err != nil {
			return ErrInvalid
		}
	}
	return nil
}

func (s *Service) validateMediaAction(tx *gorm.DB, task Task, operation string, in VideoRecoveryInput) error {
	if operation == mediaCancel {
		if task.Status == "queued" || s.canCancelUpstream(task) {
			return nil
		}
		return ErrConflict
	}
	if task.Kind == "audio" {
		if in.hasOverride() || !s.canRecoverAudio(task) {
			return ErrConflict
		}
		return nil
	}
	if task.Kind != "video" {
		return ErrNotFound
	}
	if task.Status != "failed" && task.Status != "uncertain" {
		return ErrConflict
	}
	if in.UpstreamTaskID != "" {
		if task.UpstreamTaskID != "" {
			return ErrConflict
		}
		return checkRecoveredTaskID(tx, task, in.UpstreamTaskID)
	}
	if !canRecoverVideo(task) && in.ResultURL == "" {
		return ErrConflict
	}
	return nil
}

func checkRecoveredTaskID(tx *gorm.DB, task Task, upstreamID string) error {
	var exists bool
	err := tx.Raw(`SELECT EXISTS (SELECT FROM image_tasks WHERE connection_id=? AND upstream_task_id=? AND id<>?
		UNION ALL SELECT FROM model_route_attempts WHERE connection_id=? AND upstream_request_id=? AND business_id<>?)`,
		task.ConnectionID, upstreamID, task.ID, task.ConnectionID, upstreamID, "media:"+task.ID).Scan(&exists).Error
	if err == nil && exists {
		return ErrConflict
	}
	return err
}

func latestMediaAction(tx *gorm.DB, id string) (MediaTaskAction, error) {
	var row MediaTaskAction
	err := tx.Where("task_id=?", id).Order("created_at DESC,id DESC").Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		err = nil
	}
	return row, err
}

func canRecoverVideo(task Task) bool {
	return task.Kind == "video" && (task.Status == "failed" || task.Status == "uncertain") &&
		(task.UpstreamTaskID != "" || len(task.EncryptedResult) > 0 &&
			(task.RecoveryResultVerified == nil || *task.RecoveryResultVerified))
}

func (s *Service) canCancelUpstream(task Task) bool {
	if task.Status != "processing" || task.UpstreamTaskID == "" {
		return false
	}
	var saved runtimeSnapshot
	return s.Models.OpenExecution(task.ID, task.EncryptedRuntime, &saved) == nil &&
		cancellableProviderTask(task, saved)
}

func cancellableProviderTask(task Task, saved runtimeSnapshot) bool {
	if saved.Protocol == nil {
		return false
	}
	if saved.Protocol.Manifest != nil {
		return saved.Protocol.Manifest.Cancel != nil
	}
	return task.Kind == "video" && saved.Protocol.NativeVideoCancellation(saved.Provider) &&
		apimart.ValidNativeVideoCancelID(saved.Provider, task.UpstreamTaskID)
}

func (s *Service) projectMediaActions(tx *gorm.DB, actor string, tasks []Task, ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	var actions []MediaTaskAction
	err := tx.Model(&MediaTaskAction{}).Select(`DISTINCT ON (task_id)
		id,task_id,operation,status,code,verified,created_at,updated_at`).
		Where("task_id IN ?", ids).Order("task_id,created_at DESC,id DESC").Find(&actions).Error
	if err != nil {
		return err
	}
	latest := make(map[string]MediaTaskAction, len(actions))
	for _, action := range actions {
		latest[action.TaskID] = action
	}
	for i := range tasks {
		task := &tasks[i]
		if action, ok := latest[task.ID]; ok {
			task.MediaAction = &action
			if action.active() {
				continue
			}
		}
		if task.UserID != actor {
			continue
		}
		task.CanCancel = task.Status == "queued" || s.canCancelUpstream(*task)
		task.CanRecover = canRecoverVideo(*task) || s.canRecoverAudio(*task)
	}
	return nil
}
