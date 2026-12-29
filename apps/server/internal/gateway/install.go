package gateway

import (
	"context"
	"strings"
	"time"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/access"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/models"
)

type Service struct {
	Models  *models.Directory
	APIMart *apimart.Client
}

type CatalogInstallInput struct {
	Name         string   `json:"name"`
	APIKey       string   `json:"apiKey"`
	Verification string   `json:"verification,omitempty"`
	Models       []string `json:"models"`
}

// Installation changes only supply. A key and a list of model ids cannot
// create a price book, a listing, a user or a wallet entry.
func (s *Service) InstallCatalog(
	ctx context.Context, actor string, scope models.AdminScope, id string, in CatalogInstallInput,
) (models.Connection, error) {
	result := models.Connection{}
	err := s.Models.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := access.Admin(tx, actor); err != nil {
			return err
		}
		p, err := s.catalogProvider(scope, id)
		if err != nil {
			return err
		}
		conn, err := p.runtime(in.APIKey)
		if err != nil {
			return err
		}
		checkedAt, err := s.catalogCheckedAt(actor, scope, p, in)
		if err != nil {
			return err
		}
		if len(in.Models) < 1 || len(in.Models) > 50 {
			return models.ErrInvalid
		}
		plans := make([]CatalogModel, 0, len(in.Models))
		seen := map[string]bool{}
		for _, key := range in.Models {
			candidate, e := p.model(key)
			if e != nil || seen[key] {
				return models.ErrInvalid
			}
			seen[key] = true
			plans = append(plans, candidate)
		}
		result, err = s.installCatalogTx(tx, p, conn, in.Name, checkedAt, plans)
		return err
	})
	return result, err
}

func (s *Service) installCatalogTx(
	tx *gorm.DB, preset CatalogProvider, runtime models.RuntimeConnection,
	name string, checkedAt *time.Time, plans []CatalogModel,
) (models.Connection, error) {
	scoped := s.Models.WithDB(tx)
	if strings.TrimSpace(name) == "" {
		name = preset.Name
	}
	conn, err := CreateCatalogConnection(scoped, name, runtime, checkedAt)
	if err != nil {
		return conn, err
	}
	for _, plan := range plans {
		if err := installCatalogModel(tx, scoped, conn, plan); err != nil {
			return conn, err
		}
	}
	return conn, nil
}

// CreateCatalogConnection records a directory check within the caller's install transaction.
func CreateCatalogConnection(scoped *models.Directory, name string, runtime models.RuntimeConnection,
	checkedAt *time.Time) (models.Connection, error) {
	tx := scoped.DB
	enabled := checkedAt != nil
	ctx := tx.Statement.Context
	conn, err := scoped.SaveConnection(ctx, "", models.ConnectionInput{
		Name: name, Provider: runtime.Provider, BaseURL: runtime.BaseURL, APIKey: runtime.APIKey, Enabled: &enabled,
	})
	if err != nil {
		return conn, err
	}
	if enabled {
		if err := recordCatalogCheck(tx, &conn, checkedAt); err != nil {
			return conn, err
		}
	}
	return conn, nil
}

func recordCatalogCheck(tx *gorm.DB, conn *models.Connection, checkedAt *time.Time) error {
	conn.LastTestVersion, conn.LastTestOK, conn.LastTestedAt = conn.Version, true, checkedAt
	return tx.Model(conn).Updates(map[string]any{
		"last_test_version": conn.Version, "last_test_ok": true, "last_tested_at": checkedAt,
	}).Error
}

func installCatalogModel(
	tx *gorm.DB, scoped *models.Directory, conn models.Connection, m CatalogModel,
) error {

	input := models.ModelInput{
		ConnectionID: conn.ID, TemplateID: m.templateID, Name: m.Model.Name, Enabled: &conn.Enabled,
	}
	if m.chat != nil {
		input.UpstreamModel, input.ChatConfig = &m.UpstreamModel, m.chat
	}
	_, err := scoped.SaveModel(tx.Statement.Context, "", input)
	return err
}
