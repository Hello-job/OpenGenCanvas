package relay

import (
	"context"
	"errors"
	"strconv"
	"strings"
	"time"
	"unicode"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"opengencanvas.local/server/internal/access"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/storefront"
)

var (
	ErrDuplicate  = errors.New("relay_already_connected")
	ErrDirectory  = errors.New("relay_directory_unavailable")
	ErrCredential = errors.New("relay_key_rejected")
	ErrNoMatch    = errors.New("relay_no_matching_models")
	ErrChanged    = errors.New("relay_settings_changed")
)

type Service struct {
	Plugins Registry
	Store   *storefront.Service
	Client  *apimart.Client
}

type Catalog struct {
	Plugins    Registry `json:"plugins"`
	CanPublish bool     `json:"canPublish"`
}

type Input struct {
	APIKey   string `json:"apiKey"`
	Revision string `json:"revision"`
	Publish  *bool  `json:"publish"`
}

type Result struct {
	Unsupported  int      `json:"unsupported,omitempty"`
	ConnectionID string   `json:"connectionId"`
	Installed    []string `json:"installed"`
	Skipped      []string `json:"skipped"`
	Published    bool     `json:"published"`
}

func (s *Service) Catalog(ctx context.Context, actor string) (Catalog, error) {
	tx := s.Store.DB.WithContext(ctx)
	if err := access.Admin(tx, actor); err != nil {
		return Catalog{}, err
	}
	policy, err := platform.Read(tx)
	if err != nil {
		return Catalog{}, err
	}
	return Catalog{Plugins: s.Plugins, CanPublish: policy.Policy.CreditBillingMode == platform.CreditBillingShadow}, nil
}

func (s *Service) Install(ctx context.Context, actor, id string, in Input) (Result, error) {
	tx := s.Store.DB.WithContext(ctx)
	if err := access.Admin(tx, actor); err != nil {
		return Result{}, err
	}
	if !s.Store.Configured() {
		return Result{}, models.ErrKey
	}
	key := strings.TrimSpace(in.APIKey)
	if key == "" || len(key) > 4096 || strings.IndexFunc(key, unicode.IsSpace) >= 0 ||
		strings.IndexFunc(key, unicode.IsControl) >= 0 || in.Publish == nil {
		return Result{}, models.ErrInvalid
	}
	for _, p := range s.Plugins {
		if p.ID != id {
			continue
		}
		if p.Revision != in.Revision {
			return Result{}, ErrChanged
		}
		if err := p.check(tx, *in.Publish, false); err != nil {
			return Result{}, err
		}
		return s.install(ctx, actor, p, key, *in.Publish)
	}
	return Result{}, models.ErrNotFound
}

func (p Plugin) check(tx *gorm.DB, publish, lock bool) error {
	if publish {
		policyDB := tx
		if lock {
			policyDB = tx.Clauses(clause.Locking{Strength: "SHARE"})
		}
		policy, err := platform.Read(policyDB)
		if err != nil {
			return err
		}
		if policy.Policy.CreditBillingMode != platform.CreditBillingShadow {
			return ErrChanged
		}
	}
	var count int64
	if err := tx.Model(&models.Connection{}).Where("name = ? OR base_url = ?", p.Name, p.BaseURL).
		Count(&count).Error; err != nil {
		return err
	}
	if count != 0 {
		return ErrDuplicate
	}
	return nil
}

// No network calls while holding a connection, a policy row or the catalog lock.
func (s *Service) verify(ctx context.Context, conn models.RuntimeConnection) (map[string]bool, error) {
	call, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	if conn.Provider == "apimart" && models.UsesAPIMartBilling(conn.Provider, conn.BaseURL) {
		if err := s.Client.Test(call, conn); err != nil {
			return nil, checkError(err)
		}
	}
	rows, err := s.Client.Directory(call, conn)
	if err != nil {
		return nil, checkError(err)
	}
	ids := map[string]bool{}
	for _, id := range rows {
		ids[id] = true
	}
	return ids, nil
}

func checkError(err error) error {
	var upstream *apimart.Error
	if errors.As(err, &upstream) && upstream.Code == "upstream_unauthorized" {
		return ErrCredential
	}
	return ErrDirectory
}

func (s *Service) install(ctx context.Context, actor string, p Plugin, key string, publish bool) (Result, error) {
	conn := models.RuntimeConnection{Provider: p.provider, BaseURL: p.BaseURL, APIKey: key}
	available, err := s.verify(ctx, conn)
	if err != nil {
		return Result{}, err
	}
	checked := time.Now().UTC()
	result, presets := p.match(available)
	result.Published = publish
	if len(presets) == 0 {
		return Result{}, ErrNoMatch
	}
	err = s.Store.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := access.Admin(tx, actor); err != nil {
			return err
		}
		scoped := s.Store.WithDB(tx)
		if err := scoped.LockCatalog(); err != nil {
			return err
		}
		if err := p.check(tx, publish, true); err != nil {
			return err
		}
		saved, err := gateway.CreateCatalogConnection(scoped.Directory, p.Name, conn, &checked)
		if err != nil {
			return err
		}
		result.ConnectionID = saved.ID
		return bind(ctx, scoped, actor, saved.ID, presets, publish)
	})
	if err != nil {
		return Result{}, err
	}
	return result, nil
}

// Only reviewed bindings are eligible. Never reflect arbitrary provider IDs
// (including potential credentials) back into the result.
func (p Plugin) match(available map[string]bool) (Result, []models.RelayPreset) {
	result := Result{Skipped: []string{}}
	var presets []models.RelayPreset
	matched := map[string]bool{}
	for _, m := range p.Models {
		ids := m.DirectoryIDs
		if len(ids) == 0 {
			ids = []string{m.ID}
		}
		found := false
		for _, id := range ids {
			if available[id] {
				matched[id], found = true, true
			}
		}
		if !found {
			result.Skipped = append(result.Skipped, m.ID)
			continue
		}
		result.Installed = append(result.Installed, m.ID)
		presets = append(presets, m.preset)
	}
	if p.builtinAPIMart() {
		result.Unsupported = len(available) - len(matched)
	}
	return result, presets
}

func bind(ctx context.Context, store *storefront.Service, actor, connection string,
	presets []models.RelayPreset, publish bool) error {
	ids := make([]string, 0, len(presets))
	for _, preset := range presets {
		row, err := store.SaveModel(ctx, "", preset.Input(connection))
		if err != nil {
			return err
		}
		ids = append(ids, row.ID)
	}
	if !publish {
		return nil
	}
	defs, err := store.GatewayDefinitions(ctx, ids...)
	if err != nil {
		return err
	}
	if len(defs) != len(ids) {
		return models.ErrConflict
	}
	batch := credits.ListingBatch{}
	for _, d := range defs {
		change := credits.ListingChange{ModelID: d.ID, ChannelVersion: d.ChannelVersion,
			ConnectionVersion: d.ConnectionVersion, TemplateRevision: d.Revision, Strategy: "manual"}
		for _, action := range gateway.BillableActions(d.PublicModel) {
			change.Rules = append(change.Rules, credits.Rule{Action: action, When: map[string]any{},
				Unit: "request", Rate: strconv.Itoa(credits.Scale)})
		}
		batch.Items = append(batch.Items, change)
	}
	service := credits.Service{DB: store.DB, Models: store}
	_, err = service.ChangeListings(ctx, actor, batch, false)
	return err
}
