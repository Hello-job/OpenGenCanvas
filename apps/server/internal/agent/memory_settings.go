package agent

import (
	"context"
	"strings"
	"time"
	"unicode"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/outbound"
	"opengencanvas.local/server/internal/sales"
	"opengencanvas.local/server/internal/storefront"
)

type MemorySetting struct {
	EmbeddingCurrency     string    `json:"embeddingCurrency"`
	EmbeddingCost         string    `json:"embeddingCost"`
	ID                    int       `json:"-"`
	Version               int64     `json:"version"`
	Enabled               bool      `json:"enabled"`
	ExtractionModelID     string    `json:"extractionModelId"`
	EmbeddingConnectionID string    `json:"embeddingConnectionId"`
	EmbeddingModel        string    `json:"embeddingModel"`
	EmbeddingDimensions   int       `json:"embeddingDimensions"`
	UpdatedAt             time.Time `json:"updatedAt"`
}

func (MemorySetting) TableName() string { return "agent_memory_settings" }

type memoryConnection struct {
	ID          string
	Concurrency int
	BaseURL     string
	APIKey      string
	Headers     map[string]string
	Timeout     int
}
type memorySnapshot struct {
	Microcredits       bool
	ExtractionRevision string
	ExtractionPrice    *credits.PriceSnapshot
	Setting            MemorySetting
	Extraction         memoryConnection
	ExtractionModel    string
	ExtractionConfig   models.ChatConfig
	Embedding          memoryConnection
	Namespace          string
}

func memoryConnectionFrom(c models.RuntimeConnection) memoryConnection {
	return memoryConnection{BaseURL: c.BaseURL, APIKey: c.APIKey, Headers: c.Headers, Timeout: c.RequestTimeoutSeconds, Concurrency: c.ConcurrencyLimit}
}
func (s *Service) MemorySetting(ctx context.Context) (MemorySetting, error) {
	var v MemorySetting
	e := s.DB.ORM.WithContext(ctx).First(&v, 1).Error
	return v, e
}
func (s *Service) resolveMemory(tx *gorm.DB, setting MemorySetting) (*memorySnapshot, error) {
	m := s.Models.WithDB(tx)
	var row models.Published
	if e := tx.First(&row, "id=? AND enabled AND archived_at IS NULL AND template_id IN ?",
		setting.ExtractionModelID, []string{models.ChatTemplateID, storefront.LogicalTemplate}).Error; e != nil {
		return nil, ErrInvalid
	}
	var connection models.Connection
	if e := tx.First(&connection, "id=? AND enabled AND provider=?", setting.EmbeddingConnectionID,
		"openai-compatible").Error; e != nil {
		return nil, ErrInvalid
	}
	// ResolveChat rechecks enabled connection/model and freezes their current revisions.
	chats, e := m.MemoryExtractionModels(tx.Statement.Context)
	if e != nil {
		return nil, e
	}
	revision := ""
	for _, c := range chats {
		if c.ID == row.ID {
			revision = c.Revision
		}
	}
	if revision == "" {
		return nil, ErrInvalid
	}
	extraction, e := m.ResolveChatIntent(tx.Statement.Context, row.ID, revision,
		models.RouteIntent{Action: "memory_extraction"})
	if e != nil {
		return nil, e
	}
	embedding, e := m.RuntimeConnection(tx.Statement.Context, setting.EmbeddingConnectionID)
	if e != nil {
		return nil, e
	}
	ns := hash([]any{setting.EmbeddingConnectionID, embedding.BaseURL, setting.EmbeddingModel, setting.EmbeddingDimensions})
	if _, err := outbound.ValidateURL(extraction.Runtime.BaseURL); err != nil {
		return nil, ErrInvalid
	}
	if _, err := outbound.ValidateURL(embedding.BaseURL); err != nil {
		return nil, ErrInvalid
	}
	extractionConnection := memoryConnectionFrom(extraction.Runtime)
	extractionConnection.ID = extraction.ConnectionID
	embeddingConnection := memoryConnectionFrom(embedding)
	embeddingConnection.ID = setting.EmbeddingConnectionID
	price, e := credits.FreezeSelectionTx(tx, setting.ExtractionModelID, extraction.Model.Revision, extraction.Route)
	if e != nil {
		return nil, e
	}
	return &memorySnapshot{Microcredits: true, ExtractionRevision: extraction.Model.Revision,
		ExtractionPrice: &price, Setting: setting,
		Extraction: extractionConnection, ExtractionModel: extraction.UpstreamModel,
		ExtractionConfig: extraction.Config, Embedding: embeddingConnection, Namespace: ns}, nil
}
func (s *Service) SaveMemorySetting(ctx context.Context, in MemorySetting) (MemorySetting, error) {
	var result MemorySetting
	e := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		// Use the same model-configuration lock order as accepting a run.
		if e := tx.Exec("SELECT pg_advisory_xact_lock(749082353)").Error; e != nil {
			return e
		}
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&result, 1).Error; e != nil {
			return e
		}
		if in.Version != result.Version {
			return ErrConflict
		}
		if in.EmbeddingCurrency == "" {
			in.EmbeddingCurrency = "CNY"
		}
		if !credits.ValidEmbeddingCost(in.EmbeddingCurrency, in.EmbeddingCost) {
			return ErrInvalid
		}
		in.EmbeddingModel = strings.TrimSpace(in.EmbeddingModel)
		if in.EmbeddingDimensions < 1 || in.EmbeddingDimensions > 4096 || len(in.EmbeddingModel) > 256 || strings.IndexFunc(in.EmbeddingModel, func(r rune) bool { return unicode.IsSpace(r) || unicode.IsControl(r) }) >= 0 {
			return ErrInvalid
		}
		if in.Enabled {
			if !validID(in.ExtractionModelID) || !validID(in.EmbeddingConnectionID) || in.EmbeddingModel == "" {
				return ErrInvalid
			}
			if _, e := s.resolveMemory(tx, in); e != nil {
				return e
			}
		}
		in.ID = 1
		in.Version = result.Version + 1
		in.UpdatedAt = time.Now().UTC()
		if e := tx.Save(&in).Error; e != nil {
			return e
		}
		result = in
		return nil
	})
	return result, e
}
func (s *Service) snapshotMemory(tx *gorm.DB, r Run) (*memorySnapshot, error) {
	var setting MemorySetting
	if e := tx.First(&setting, 1).Error; e != nil {
		return nil, e
	}
	if !setting.Enabled || runCanvasID(r) == "" {
		return nil, nil
	}
	return s.resolveMemory(tx.WithContext(sales.WithActor(tx.Statement.Context, r.UserID)), setting)
}
