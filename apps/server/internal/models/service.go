package models

import (
	"context"
	"crypto/cipher"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"os"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"opengencanvas.local/server/internal/newapi"
	"opengencanvas.local/server/internal/platform"
)

var (
	ErrInvalid   = errors.New("invalid_model_configuration")
	ErrConflict  = errors.New("model_configuration_changed")
	ErrDuplicate = errors.New("model_binding_exists")
	ErrNotFound  = errors.New("model_configuration_not_found")
	ErrKey       = errors.New("model_encryption_unavailable")
)

type Connection struct {
	DeletedAt             gorm.DeletedAt `json:"-"`
	SortOrder             int            `json:"sortOrder" gorm:"default:2147483647"`
	AffectedModels        []string       `json:"affectedModels,omitempty" gorm:"-"`
	NewAPIReceipts        bool           `json:"newApiReceipts" gorm:"column:new_api_receipts"`
	ID                    string         `json:"id" gorm:"primaryKey"`
	Name                  string         `json:"name"`
	Provider              string         `json:"provider"`
	BaseURL               string         `json:"baseUrl"`
	EncryptedKey          []byte         `json:"-"`
	Enabled               bool           `json:"enabled"`
	Version               int64          `json:"version"`
	CreatedAt             time.Time      `json:"createdAt"`
	UpdatedAt             time.Time      `json:"updatedAt"`
	HasKey                bool           `json:"hasKey" gorm:"-"`
	EncryptedHeaders      []byte         `json:"-"`
	Headers               []HeaderStatus `json:"headers" gorm:"-"`
	RequestTimeoutSeconds int            `json:"requestTimeoutSeconds"`
	ConcurrencyLimit      int            `json:"concurrencyLimit"`
	LastTestedAt          *time.Time     `json:"lastTestedAt,omitempty"`
	LastTestVersion       int64          `json:"lastTestVersion"`
	LastTestOK            bool           `json:"lastTestOk"`
	LastTestError         string         `json:"lastTestError"`
}

func (Connection) TableName() string { return "provider_connections" }

type Published struct {
	DisplayIcon        string                       `json:"displayIcon,omitempty"`
	DisplayDescription string                       `json:"displayDescription,omitempty"`
	Tags               []string                     `json:"tags,omitempty" gorm:"serializer:json;type:jsonb;default:[]"`
	UpstreamVariants   UpstreamVariants             `json:"upstreamVariants,omitempty" gorm:"serializer:json;type:jsonb"`
	AffectedModels     []string                     `json:"affectedModels,omitempty" gorm:"-"`
	ChatRevision       int64                        `json:"-" gorm:"->"`
	GatewayModelID     string                       `json:"gatewayModelId" gorm:"default:(-)"`
	CanArchive         bool                         `json:"canArchive" gorm:"-"`
	AdminManaged       bool                         `json:"-"`
	CustomMedia        *CustomMedia                 `json:"customMedia,omitempty" gorm:"serializer:json;type:jsonb"`
	ArchivedAt         *time.Time                   `json:"-"`
	ID                 string                       `json:"id" gorm:"primaryKey"`
	ConnectionID       string                       `json:"connectionId"`
	TemplateID         string                       `json:"templateId"`
	Name               string                       `json:"name"`
	Enabled            bool                         `json:"enabled"`
	SortOrder          int                          `json:"sortOrder"`
	Version            int64                        `json:"version"`
	CreatedAt          time.Time                    `json:"createdAt"`
	UpdatedAt          time.Time                    `json:"updatedAt"`
	OverridesJSON      string                       `json:"-" gorm:"column:parameter_overrides;type:jsonb"`
	Overrides          map[string]ParameterOverride `json:"overrides" gorm:"-"`
	UpstreamModel      *string                      `json:"upstreamModel,omitempty"`
	ChatConfigJSON     *string                      `json:"-" gorm:"column:chat_config;type:jsonb"`
	ChatConfig         *ChatConfig                  `json:"chatConfig,omitempty" gorm:"-"`
	BoundTemplate      *Template                    `json:"boundTemplate,omitempty" gorm:"-"`
}

func (Published) TableName() string { return "published_models" }

type ConnectionInput struct {
	NewAPIReceipts        *bool          `json:"newApiReceipts"`
	Name                  string         `json:"name"`
	Provider              string         `json:"provider"`
	BaseURL               string         `json:"baseUrl"`
	APIKey                string         `json:"apiKey"`
	Enabled               *bool          `json:"enabled"`
	Version               int64          `json:"version"`
	Headers               *[]HeaderInput `json:"headers"`
	RequestTimeoutSeconds *int           `json:"requestTimeoutSeconds"`
	ConcurrencyLimit      *int           `json:"concurrencyLimit"`
}
type ModelInput struct {
	UpstreamVariants *UpstreamVariants             `json:"upstreamVariants"`
	GatewayModelID   string                        `json:"gatewayModelId,omitempty"`
	CustomMedia      *CustomMedia                  `json:"customMedia"`
	ConnectionID     string                        `json:"connectionId"`
	TemplateID       string                        `json:"templateId"`
	Name             string                        `json:"name"`
	Enabled          *bool                         `json:"enabled"`
	Version          int64                         `json:"version"`
	Overrides        *map[string]ParameterOverride `json:"overrides"`
	UpstreamModel    *string                       `json:"upstreamModel"`
	ChatConfig       *ChatConfig                   `json:"chatConfig"`
}
type OrderItem struct {
	ID      string `json:"id"`
	Version int64  `json:"version"`
}
type Directory struct {
	Deployment     *newapi.Client
	DB             *gorm.DB
	cipher         cipher.AEAD
	channelPresets []ConnectionPreset
	chatResources  *platform.ResourcePolicy
}

func New(db *gorm.DB, key string) (*Directory, error) {
	s := &Directory{DB: db}
	if err := s.loadChannelPresets(os.Getenv("MODEL_CHANNEL_PRESETS_FILE")); err != nil {
		return nil, err
	}
	if key != "" {
		a, e := cipherFor(key)
		if e != nil {
			return nil, e
		}
		s.cipher = a
	}
	return s, nil
}
func (s *Directory) Configured() bool { return s.cipher != nil }

// WithDB keeps configuration checks inside the caller's existing transaction.
func (s *Directory) WithDB(db *gorm.DB) *Directory {
	cloned := *s
	cloned.DB = db
	return &cloned
}
func NewID() string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	b[6] = b[6]&0x0f | 0x40
	b[8] = b[8]&0x3f | 0x80
	h := hex.EncodeToString(b[:])
	return h[:8] + "-" + h[8:12] + "-" + h[12:16] + "-" + h[16:20] + "-" + h[20:]
}
func ValidID(id string) bool {
	if len(id) != 36 || id[8] != '-' || id[13] != '-' || id[18] != '-' || id[23] != '-' {
		return false
	}
	_, e := hex.DecodeString(strings.ReplaceAll(id, "-", ""))
	return e == nil
}
func LookupError(err error) error {
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return ErrNotFound
	}
	return err
}
func LockCatalogTx(tx *gorm.DB) error {
	return tx.Exec("SELECT pg_advisory_xact_lock(?)", int64(749082353)).Error
}
func ValidName(s string) bool { return len(s) > 0 && len([]rune(s)) <= 100 }
func (s *Directory) Connections(ctx context.Context) ([]Connection, error) {
	rows := []Connection{}
	err := s.DB.WithContext(ctx).Order("sort_order, created_at, id").Find(&rows).Error
	if err != nil {
		return nil, err
	}
	for i := range rows {

		rows[i].HasKey = len(rows[i].EncryptedKey) > 0
		if e := s.headerStatus(&rows[i]); e != nil {
			return nil, e
		}
	}
	return rows, err
}

func (s *Directory) SaveConnection(ctx context.Context, id string, in ConnectionInput) (Connection, error) {
	if s.cipher == nil {
		return Connection{}, ErrKey
	}
	in.Name = strings.TrimSpace(in.Name)
	in.APIKey = strings.TrimSpace(in.APIKey)
	target, e := s.connectionEndpoint(in)
	if e != nil {
		return Connection{}, e
	}
	var row Connection
	e = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := LockCatalogTx(tx); e != nil {
			return e
		}
		if id == "" {
			if in.Version != 0 || in.APIKey == "" && (*in.Enabled || !AllowsCredentiallessDraft(in.Provider, target)) {
				return ErrInvalid
			}
			row = Connection{ID: NewID(), Provider: in.Provider, Version: 1,
				RequestTimeoutSeconds: 120, ConcurrencyLimit: 2}
			if in.APIKey == "" {
				row.EncryptedKey = []byte{}
			}
		} else {
			if err := s.lockConnectionEdit(tx, &row, id, target, in); err != nil {
				return err
			}
			row.Version++
		}
		row.Name = in.Name
		row.BaseURL = target
		if err := updateReceiptMode(&row, in.NewAPIReceipts); err != nil {
			return err
		}
		row.Enabled = *in.Enabled
		row.LastTestedAt = nil
		row.LastTestVersion = 0
		row.LastTestOK = false
		row.LastTestError = ""
		if in.APIKey != "" {
			row.EncryptedKey = seal(s.cipher, row.ID, in.APIKey)
		}
		if e := s.applyConnectionSettings(&row, in); e != nil {
			return e
		}
		return tx.Save(&row).Error
	})
	row.HasKey = len(row.EncryptedKey) > 0
	if e == nil {
		e = s.headerStatus(&row)
	}
	return row, e
}
func (s *Directory) Models(ctx context.Context) ([]Published, error) {
	rows := []Published{}
	e := ChannelModels(s.DB.WithContext(ctx)).Order("sort_order, created_at, id").Find(&rows).Error
	if e == nil {
		for i := range rows {

			rows[i].CanArchive = rows[i].canArchive()
			if e = decodeOverrides(&rows[i]); e != nil {
				return nil, e
			}
			if e = decodeChatConfig(&rows[i]); e != nil {
				return nil, e
			}
			t, ok := rows[i].definition()
			if ok && (rows[i].CustomMedia != nil ||
				(t.Provider == "apimart" && !CuratedSelection(t.Kind, t.ID)) || t.ID == GatewayImageTemplateID) {
				presented := adminTemplate(t)
				rows[i].BoundTemplate = &presented
			}
		}
	}
	return rows, e
}
func (s *Directory) SaveModel(ctx context.Context, id string, in ModelInput) (Published, error) {
	if in.Enabled == nil || !ValidID(in.ConnectionID) {
		return Published{}, ErrInvalid
	}
	var row Published
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := LockCatalogTx(tx); e != nil {
			return e
		}
		if err := loadModelForEdit(tx, id, in, &row); err != nil {
			return err
		}
		if err := s.configureModel(tx, &row, in, id == ""); err != nil {
			return err
		}
		if id == "" {
			return tx.Create(&row).Error
		}
		return tx.Save(&row).Error
	})
	if err == nil {
		row.CanArchive = row.canArchive()
		err = decodeOverrides(&row)
	}
	return row, err
}

func loadModelForEdit(tx *gorm.DB, id string, in ModelInput, row *Published) error {
	if id == "" {
		if in.Version != 0 {
			return ErrInvalid
		}
		var last Published
		if e := tx.Order("sort_order DESC").Limit(1).Find(&last).Error; e != nil {
			return e
		}
		*row = Published{ID: NewID(), ConnectionID: in.ConnectionID, TemplateID: in.TemplateID,
			SortOrder: last.SortOrder + 1, Version: 1}
	} else {
		if !ValidID(id) {
			return ErrNotFound
		}
		if e := ChannelModels(tx).Clauses(clause.Locking{Strength: "UPDATE"}).
			First(row, "id = ?", id).Error; e != nil {
			return LookupError(e)
		}
		if row.Version != in.Version {
			return ErrConflict
		}
		if row.ConnectionID != in.ConnectionID || row.TemplateID != in.TemplateID {
			return ErrInvalid
		}
		row.Version++
	}
	return nil
}

func linkGatewayModel(tx *gorm.DB, row *Published, id string, t Template) error {
	if id == "" || id == row.GatewayModelID {
		return nil
	}
	if !ValidID(id) {
		return ErrInvalid
	}
	var source Published
	if err := ChannelModels(tx).Where("gateway_model_id=?", id).Take(&source).Error; err != nil {
		return LookupError(err)
	}
	original, ok := source.definition()
	if !ok || original.Kind != t.Kind || original.AudioMode != t.AudioMode || original.AvatarMode != t.AvatarMode {
		return ErrInvalid
	}
	row.GatewayModelID = id
	return nil
}

func (s *Directory) configureModel(tx *gorm.DB, row *Published, in ModelInput, creating bool) error {
	if in.UpstreamVariants != nil {
		row.UpstreamVariants = *in.UpstreamVariants
	}
	if in.CustomMedia != nil {
		row.CustomMedia = in.CustomMedia
	}
	t, ok := row.definition()
	if !ok {
		return ErrInvalid
	}
	row.AdminManaged = true
	if err := linkGatewayModel(tx, row, in.GatewayModelID, t); err != nil {
		return err
	}
	row.TemplateID = t.ID
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		in.Name = t.Name
	}
	if !ValidName(in.Name) || (*in.Enabled && t.Execution != nil && t.Execution.UnavailableReason != "") {
		return ErrInvalid
	}
	if e := s.validateModelConnection(tx, in, t); e != nil {
		return e
	}
	if *in.Enabled && !row.Enabled && t.Kind != "chat" && !executable(t) {
		return ErrInvalid
	}
	row.Name = in.Name
	row.Enabled = *in.Enabled
	if e := applyChatConfig(row, in, t, creating); e != nil {
		return e
	}
	if creating {
		if e := ensureNewModelBinding(tx, *row); e != nil {
			return e
		}
	}
	if e := applyOverrides(row, in.Overrides, t); e != nil {
		return e
	}
	if row.CustomMedia != nil {
		presented := adminTemplate(t)
		row.BoundTemplate = &presented
	}
	return nil
}

func (s *Directory) validateModelConnection(tx *gorm.DB, in ModelInput, t Template) error {
	var conn Connection
	if err := tx.First(&conn, "id = ?", in.ConnectionID).Error; err != nil {
		return LookupError(err)
	}
	if t.Provider == "manifest" && s.Deployment.IsPrivateTarget(conn.BaseURL) {
		return ErrInvalid
	}
	if !compatibleChannel(conn.Provider, t) || (*in.Enabled && !conn.Enabled) ||
		*in.Enabled && !t.allowsVideoEndpoint(conn.BaseURL) {
		return ErrInvalid
	}
	if !*in.Enabled {
		return nil
	}
	if s.cipher == nil {
		return ErrKey
	}
	_, err := open(s.cipher, conn.ID, conn.EncryptedKey)
	return err
}

func ensureNewModelBinding(tx *gorm.DB, row Published) error {
	query := tx.Model(&Published{}).Where("connection_id = ? AND archived_at IS NULL", row.ConnectionID)
	duplicate := ErrConflict
	if row.UpstreamModel != nil {
		query = query.Where("upstream_model = ?", *row.UpstreamModel)
		duplicate = ErrDuplicate
	} else {
		query = query.Where("template_id = ? AND upstream_model IS NULL", row.TemplateID)
	}
	var count int64
	if err := query.Count(&count).Error; err != nil {
		return err
	}
	if count > 0 {
		return duplicate
	}
	return nil
}

func (s *Directory) Reorder(ctx context.Context, items []OrderItem) error {
	if len(items) > 1000 {
		return ErrInvalid
	}
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := LockCatalogTx(tx); e != nil {
			return e
		}
		var rows []Published
		if e := ChannelModels(tx).Find(&rows).Error; e != nil {
			return e
		}
		if len(rows) != len(items) {
			return ErrConflict
		}
		versions := map[string]int64{}
		for _, r := range rows {
			versions[r.ID] = r.Version
		}
		for i, item := range items {
			v, ok := versions[item.ID]
			if !ok || v != item.Version {
				return ErrConflict
			}
			delete(versions, item.ID)
			if e := tx.Model(&Published{}).Where("id = ?", item.ID).
				Updates(map[string]any{"sort_order": i, "version": item.Version + 1}).Error; e != nil {
				return e
			}
		}
		return nil
	})
}
func (s *Directory) MediaChannels(ctx context.Context, avatar bool) ([]PublicModel, error) {
	result := []PublicModel{}
	if s.cipher == nil {
		return result, nil
	}
	var rows []struct {
		Published
		ChannelLabel string
		EncryptedKey []byte
		Provider     string
	}
	e := s.DB.WithContext(ctx).Table("published_models AS m").
		Select("m.*, c.name AS channel_label, c.encrypted_key, c.provider").
		Joins("JOIN provider_connections c ON c.id = m.connection_id").
		Where("m.enabled AND m.archived_at IS NULL AND c.enabled").
		Order("m.sort_order, m.created_at, m.id").Scan(&rows).Error
	if e != nil {
		return nil, e
	}
	for _, r := range rows {
		t, ok := r.Published.definition()
		if !ok || (t.AvatarMode != "") != avatar || !compatibleChannel(r.Provider, t) ||
			(t.Kind != "image" && t.Kind != "video" && t.Kind != "audio") {
			continue
		}
		if _, e := open(s.cipher, r.ConnectionID, r.EncryptedKey); e != nil {
			return nil, ErrKey
		}
		if e := decodeOverrides(&r.Published); e != nil {
			return nil, e
		}
		m, e := EffectiveModel(t, r.Overrides)
		if e != nil {
			return nil, e
		}
		m.Selection, m.ChannelLabel, m.Tags = "channel", r.ChannelLabel, r.Tags
		m.ID, m.GatewayModelID = r.ID, r.GatewayModelID
		m.Name = r.Name
		m.CanGenerate = executable(t)
		if t.Execution != nil {
			m.InputImageRole = t.Execution.ImageRole
			if t.Execution.ImageField == "first_frame_image" {
				m.InputImageRole = "first_frame"
			}
			m.PromptLimit = t.Execution.PromptLimit
			m.MinImages = t.Execution.MinImages
			m.ImageOperations = t.Execution.ImageOperations
			m.MaxImages = t.Execution.MaxImages
			m.MinVideos = t.Execution.MinVideos
			m.MaxVideos = t.Execution.MaxVideos
			m.UnavailableReason = t.Execution.UnavailableReason
		}
		m.Description, m.Icon = directMediaPresentation(r.Published, t.ID, m)
		result = append(result, m)
	}
	return result, nil
}

func (s *Directory) lockConnectionEdit(tx *gorm.DB, row *Connection, id, target string, in ConnectionInput) error {
	if !ValidID(id) {
		return ErrNotFound
	}
	if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
		First(row, "id = ?", id).Error; e != nil {
		return LookupError(e)
	}
	if row.Version != in.Version {
		return ErrConflict
	}
	if !validConnectionEdit(*row, target, in) {
		return ErrInvalid
	}
	if err := validateNativeVideoConnectionEdit(tx, id, in, target); err != nil {
		return err
	}
	if in.APIKey == "" && *in.Enabled {
		if len(row.EncryptedKey) == 0 {
			return ErrInvalid
		}
		if _, err := open(s.cipher, row.ID, row.EncryptedKey); err != nil {
			return err
		}
	}
	// Keep a copied draft when the disabled clone is enabled at the same endpoint.
	// A live account observation always expires on a connection change.
	if row.BaseURL == target {
		return tx.Table("model_supplier_cost_drafts").
			Where("connection_id=? AND connection_version=? AND copied", row.ID, row.Version).
			Update("connection_version", row.Version+1).Error
	}
	return nil
}
