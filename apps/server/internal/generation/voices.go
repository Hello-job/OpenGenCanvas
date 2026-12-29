package generation

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/riverqueue/river"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storefront"
)

var ErrVoiceLimit = errors.New("audio_voice_limit")
var ErrVoiceInvalid = errors.New("invalid_audio_voice")
var ErrVoiceNotFound = errors.New("audio_voice_not_found")
var ErrVoiceConflict = errors.New("audio_voice_conflict")

type Voice struct {
	BillingProtocol  int        `json:"-"`
	ModelID          *string    `json:"-"`
	TemplateRevision string     `json:"-"`
	ConsentedAt      *time.Time `json:"-"`
	ID               string     `json:"id" gorm:"primaryKey"`
	UserID           *string    `json:"-"`
	ConnectionID     string     `json:"-"`
	ProviderKey      string     `json:"-"`
	Name             string     `json:"name"`
	Kind             string     `json:"kind"`
	Status           string     `json:"status"`
	Version          int64      `json:"version"`
	RequestID        *string    `json:"-"`
	RequestHash      string     `json:"-"`
	SampleAssetID    *string    `json:"-"`
	EncryptedRuntime []byte     `json:"-"`
	UpstreamFileID   *int64     `json:"-"`
	ErrorCode        string     `json:"errorCode"`
	FirstUsedAt      *time.Time `json:"firstUsedAt,omitempty"`
	DeletedAt        *time.Time `json:"-"`
	CreatedAt        time.Time  `json:"createdAt"`
	UpdatedAt        time.Time  `json:"-"`
	Favorite         bool       `json:"favorite" gorm:"-"`
	Default          bool       `json:"default" gorm:"-"`
	ParameterValue   string     `json:"parameterValue,omitempty" gorm:"-"`
	Preview          *Task      `json:"preview,omitempty" gorm:"-"`
}

func (Voice) TableName() string { return "audio_voices" }

type voiceFavorite struct {
	UserID  string `gorm:"primaryKey"`
	VoiceID string `gorm:"primaryKey"`
}

func (voiceFavorite) TableName() string { return "audio_voice_favorites" }
func voiceSystemID(conn, key string) string {
	b := sha256.Sum256([]byte("voice:" + conn + ":" + key))
	b[6] = b[6]&15 | 80
	b[8] = b[8]&63 | 128
	v := hex.EncodeToString(b[:16])
	return v[:8] + "-" + v[8:12] + "-" + v[12:16] + "-" + v[16:20] + "-" + v[20:]
}
func defaultVoiceParameters(m models.PublicModel) map[string]any {
	p := map[string]any{}
	for _, f := range m.Fields {
		p[f.Key] = f.Default
	}
	return p
}
func (s *Service) voiceExecution(ctx context.Context, tx *gorm.DB,
	model, revision, action string) (storefront.Execution, error) {
	catalog, e := s.Models.WithDB(tx).Public(ctx)
	if e != nil {
		return storefront.Execution{}, e
	}
	for _, m := range catalog {
		if m.ID == model && m.SupportsVoiceLibrary && m.CanGenerate {
			if revision != "" && revision != m.Revision {
				return storefront.Execution{}, models.ErrConflict
			}
			intent := models.RouteIntent{Parameters: defaultVoiceParameters(m), Action: action}
			return s.Models.WithDB(tx).ResolveMediaIntent(ctx, model, m.Revision, intent, false)
		}
	}
	return storefront.Execution{}, ErrVoiceNotFound
}
func (s *Service) ensureSystemVoices(ctx context.Context, ex storefront.Execution) error {
	var entries []apimart.SystemVoice
	if ex.Runtime.Provider == "minimax" {
		var count int64
		if e := s.DB.ORM.WithContext(ctx).Model(&Voice{}).Where("connection_id=? AND kind='system' AND updated_at>?", ex.ConnectionID, time.Now().Add(-time.Hour)).Count(&count).Error; e != nil {
			return e
		}
		if count > 0 {
			return nil
		}
		callCtx, cancel := context.WithTimeout(ctx, time.Duration(ex.Runtime.RequestTimeoutSeconds)*time.Second)
		defer cancel()
		var e error
		entries, e = s.Upstream.MiniMaxVoices(callCtx, ex.Runtime)
		if e != nil {
			return e
		}
	} else {
		entries = modelVoices(ex)
	}
	return s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		keys := make([]string, 0, len(entries))
		for _, entry := range entries {
			keys = append(keys, entry.Key)
		}
		if ex.Runtime.Provider == "minimax" {
			if e := tx.Model(&Voice{}).Where("connection_id=? AND kind='system' AND provider_key NOT IN ?", ex.ConnectionID, keys).Update("deleted_at", time.Now().UTC()).Error; e != nil {
				return e
			}
		}
		for _, v := range entries {
			name := strings.TrimSpace(v.Name)
			if name == "" {
				name = v.Key
			}
			row := Voice{ID: voiceSystemID(ex.ConnectionID, v.Key), ConnectionID: ex.ConnectionID, ProviderKey: v.Key, Name: name, Kind: "system", Status: "ready", Version: 1}
			if e := tx.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "connection_id"}, {Name: "provider_key"}}, DoUpdates: clause.Assignments(map[string]any{"name": name, "updated_at": time.Now().UTC(), "deleted_at": nil})}).Create(&row).Error; e != nil {
				return e
			}
		}
		return nil
	})
}
func modelVoices(ex storefront.Execution) []apimart.SystemVoice {
	var entries []apimart.SystemVoice
	for _, f := range ex.Model.Fields {
		if f.Key != "voice" {
			continue
		}
		for _, o := range f.Options {
			if k, ok := o.Value.(string); ok {
				entries = append(entries, apimart.SystemVoice{Key: k, Name: o.Label})
			}
		}
	}
	return entries
}

func voiceAllowed(ex storefront.Execution, v Voice) bool {
	if ex.Runtime.Provider == "minimax" {
		return v.Kind == "system" || ex.Protocol.VoiceCloning
	}
	if v.Kind != "system" {
		return false
	}
	for _, f := range ex.Model.Fields {
		if f.Key == "voice" {
			for _, o := range f.Options {
				if o.Value == v.ProviderKey {
					return true
				}
			}
		}
	}
	return false
}
func (s *Service) ListVoices(ctx context.Context, user, model string) ([]Voice, error) {
	ex, e := s.voiceExecution(ctx, s.DB.ORM, model, "", "generation")
	if e != nil {
		return nil, e
	}
	if e = s.ensureSystemVoices(ctx, ex); e != nil {
		return nil, e
	}
	result := []Voice{}
	if e = s.DB.ORM.WithContext(ctx).Where("connection_id=? AND deleted_at IS NULL AND (user_id IS NULL OR user_id=?)", ex.ConnectionID, user).Order("kind DESC,created_at,id").Find(&result).Error; e != nil {
		return nil, e
	}
	var favs []voiceFavorite
	if e = s.DB.ORM.WithContext(ctx).Where("user_id=?", user).Find(&favs).Error; e != nil {
		return nil, e
	}
	favorite := map[string]bool{}
	for _, f := range favs {
		favorite[f.VoiceID] = true
	}
	defaultKey := ex.Protocol.DefaultVoice
	if v, ok := defaultVoiceParameters(ex.Model)["voice"].(string); ok {
		defaultKey = v
	}
	var previewRows []Task
	if e = s.DB.ORM.WithContext(ctx).Select("DISTINCT ON (voice_id) *").Where("user_id=? AND model_id=? AND template_revision=? AND voice_preview", user, model, ex.Model.Revision).Order("voice_id,created_at DESC,id DESC").Find(&previewRows).Error; e != nil {
		return nil, e
	}
	previews := map[string]Task{}
	for _, row := range previewRows {
		if row.VoiceID == nil {
			continue
		}
		task, err := s.Get(ctx, user, row.ID)
		if err != nil {
			return nil, err
		}
		previews[*row.VoiceID] = task
	}
	filtered := []Voice{}
	for _, v := range result {
		if !voiceAllowed(ex, v) {
			continue
		}
		v.Favorite = favorite[v.ID]
		v.Default = v.ProviderKey == defaultKey
		if ex.Runtime.Provider != "minimax" {
			v.ParameterValue = v.ProviderKey
		}
		if task, ok := previews[v.ID]; ok {
			v.Preview = &task
		}
		filtered = append(filtered, v)
	}
	return filtered, nil
}
func ownedVoice(tx *gorm.DB, user, id string, private bool) (Voice, error) {
	if !validID(id) {
		return Voice{}, ErrVoiceNotFound
	}
	var v Voice
	q := tx.Where("id=? AND deleted_at IS NULL", id)
	if private {
		q = q.Where("user_id=? AND kind='clone'", user)
	} else {
		q = q.Where("user_id IS NULL OR user_id=?", user)
	}
	if e := q.Take(&v).Error; e != nil {
		if errors.Is(e, gorm.ErrRecordNotFound) {
			return v, ErrVoiceNotFound
		}
		return v, e
	}
	return v, nil
}
func (s *Service) FavoriteVoice(ctx context.Context, user, id string, value bool) error {
	return s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := platform.LockUser(tx, user); e != nil {
			return e
		}
		if _, e := ownedVoice(tx, user, id, false); e != nil {
			return e
		}
		row := voiceFavorite{user, id}
		if !value {
			return tx.Delete(&row).Error
		}
		return tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error
	})
}
func (s *Service) EditVoice(ctx context.Context, user, id, name string, version int64, remove bool) error {
	name = strings.TrimSpace(name)
	if version < 1 || (!remove && (name == "" || len([]rune(name)) > 100 || strings.ContainsAny(name, "\x00\r\n"))) {
		return ErrVoiceInvalid
	}
	return s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := platform.LockUser(tx, user); e != nil {
			return e
		}
		if _, e := ownedVoice(tx, user, id, true); e != nil {
			return e
		}
		values := map[string]any{"version": gorm.Expr("version+1"), "updated_at": time.Now().UTC()}
		if remove {
			values["deleted_at"] = time.Now().UTC()
		} else {
			values["name"] = name
		}
		r := tx.Model(&Voice{}).Where("id=? AND version=?", id, version).Updates(values)
		if r.Error != nil {
			return r.Error
		}
		if r.RowsAffected != 1 {
			return ErrVoiceConflict
		}
		return nil
	})
}

// resolveVoice executes within task acceptance, under the account and configuration locks.
// Jobs keep the exact key inside their encrypted snapshot even if the user later removes the entry.
func (s *Service) resolveVoice(tx *gorm.DB, user, id string, ex storefront.Execution,
	params map[string]any) (*Voice, error) {
	if !ex.Protocol.VoiceLibrary {
		if id != "" {
			return nil, ErrVoiceInvalid
		}
		return nil, nil
	}
	var v Voice
	if id == "" {
		key := ex.Protocol.DefaultVoice
		if value, ok := params["voice"].(string); ok {
			key = value
		}
		if key == "" {
			return nil, ErrVoiceInvalid
		}
		v = Voice{ID: voiceSystemID(ex.ConnectionID, key), ConnectionID: ex.ConnectionID, ProviderKey: key, Name: key, Kind: "system", Status: "ready", Version: 1}
		if e := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&v).Error; e != nil {
			return nil, e
		}
		if e := tx.Where("id=?", v.ID).Take(&v).Error; e != nil {
			return nil, e
		}
	} else {
		var e error
		v, e = ownedVoice(tx, user, id, false)
		if e != nil {
			return nil, e
		}
	}
	if v.DeletedAt != nil || v.ConnectionID != ex.ConnectionID || v.Status != "ready" || !voiceAllowed(ex, v) {
		return nil, ErrVoiceInvalid
	}
	if ex.Runtime.Provider != "minimax" && params["voice"] != v.ProviderKey {
		return nil, ErrVoiceInvalid
	}
	return &v, nil
}

type VoiceCloneInput struct {
	RequestID        string `json:"requestId"`
	ModelID          string `json:"modelId"`
	TemplateRevision string `json:"templateRevision"`
	SampleAssetID    string `json:"sampleAssetId"`
	Name             string `json:"name"`
	Consent          bool   `json:"consent"`
}

func (s *Service) CloneVoice(ctx context.Context, user string, in VoiceCloneInput) (Voice, error) {
	in.Name = strings.TrimSpace(in.Name)
	if !in.Consent || !validID(in.RequestID) || !validID(in.ModelID) || !validID(in.SampleAssetID) || in.Name == "" || len([]rune(in.Name)) > 100 || strings.ContainsAny(in.Name, "\x00\r\n") {
		return Voice{}, ErrVoiceInvalid
	}
	raw, _ := json.Marshal(in)
	sum := sha256.Sum256(raw)
	hash := hex.EncodeToString(sum[:])
	var v Voice
	e := credits.Admission(ctx, s.DB, func(tx *gorm.DB, sqlTx *sql.Tx) error {
		if e := platform.LockUser(tx, user); e != nil {
			return e
		}
		if e := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?,71))", user).Error; e != nil {
			return e
		}
		err := tx.Where("user_id=? AND request_id=?", user, in.RequestID).Take(&v).Error
		if err == nil {
			if v.RequestHash != hash {
				return ErrVoiceConflict
			}
			return nil
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		var n int64
		if e := tx.Model(&Task{}).Where("user_id=? AND request_id=?", user, in.RequestID).Count(&n).Error; e != nil {
			return e
		}
		if n > 0 {
			return ErrVoiceConflict
		}
		setting, e := platform.Read(tx)
		if e != nil {
			return e
		}
		if e = platform.Rate(tx, user, "task-create", setting.Policy.Request.TaskCreatePerMinute); e != nil {
			return e
		}
		if e = tx.Model(&Voice{}).Where("user_id=? AND deleted_at IS NULL", user).Count(&n).Error; e != nil {
			return e
		}
		if n >= 50 {
			return ErrVoiceLimit
		}
		if e = tx.Model(&Task{}).Where("user_id=? AND status IN ?", user, active).Count(&n).Error; e != nil {
			return e
		}
		var clones int64
		if e = tx.Model(&Voice{}).Where("user_id=? AND status IN ?", user, []string{"queued", "uploading", "cloning"}).Count(&clones).Error; e != nil {
			return e
		}
		if n+clones >= int64(setting.Policy.Task.ActiveMedia) {
			return ErrBusy
		}
		if e = tx.Exec("SELECT pg_advisory_xact_lock(?)", int64(749082353)).Error; e != nil {
			return e
		}
		ex, e := s.voiceExecution(ctx, tx, in.ModelID, in.TemplateRevision, "voice_clone")
		if e != nil {
			return e
		}
		if !ex.Protocol.VoiceCloning || ex.Runtime.Provider != "minimax" {
			return ErrVoiceInvalid
		}
		var sample voiceSample
		if e = tx.Where("user_id=? AND asset_id=?", user, in.SampleAssetID).Take(&sample).Error; e != nil {
			if errors.Is(e, gorm.ErrRecordNotFound) {
				return ErrVoiceNotFound
			}
			return e
		}
		id := newID()
		runtime := snapshot(ex.Runtime)
		runtime.Policy = &setting.Policy
		runtime.Protocol = ex.Protocol
		sealed, e := s.Models.SealExecution("voice:"+id, runtime)
		if e != nil {
			return e
		}
		consented := time.Now().UTC()
		v = Voice{BillingProtocol: 1, ModelID: &in.ModelID, TemplateRevision: ex.Model.Revision, ConsentedAt: &consented, ID: id, UserID: &user, ConnectionID: ex.ConnectionID, ProviderKey: "omv" + strings.ReplaceAll(id, "-", ""), Name: in.Name, Kind: "clone", Status: "queued", Version: 1, RequestID: &in.RequestID, RequestHash: hash, SampleAssetID: &in.SampleAssetID, EncryptedRuntime: sealed}
		if e = tx.Create(&v).Error; e != nil {
			return e
		}
		if _, e = credits.BeginExecutionTx(tx, credits.ExecutionInput{Route: ex.Route,
			BusinessID: "voice:" + id, ScopeID: scope.PersonalID(user), ActorID: user, ModelID: in.ModelID,
			ModelName: ex.Model.Name, TemplateRevision: ex.Model.Revision, InputHash: hash, Kind: "voice",
			Action: "voice_clone", Parameters: map[string]any{}, Prompt: in.Name}); e != nil {
			return e
		}
		_, e = s.Queue.InsertTx(ctx, sqlTx, VoiceArgs{VoiceID: id}, &river.InsertOpts{Queue: "images", MaxAttempts: 1000})
		return e
	})
	if e != nil {
		return Voice{}, e
	}
	return v, nil
}
