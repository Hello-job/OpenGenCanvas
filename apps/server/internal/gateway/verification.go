package gateway

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"slices"
	"strings"
	"time"

	"opengencanvas.local/server/internal/access"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/models"
)

type CatalogKeyInput struct {
	APIKey string `json:"apiKey"`
}

type CatalogVerification struct {
	Verification string    `json:"verification"`
	Available    []string  `json:"available"`
	CheckedAt    time.Time `json:"checkedAt"`
}

type catalogProof struct {
	Preset      string
	Scope       models.AdminScope
	Endpoint    string
	Fingerprint string
	Available   []string
	CheckedAt   time.Time
}

func (s *Service) VerifyCatalogKey(
	ctx context.Context, actor string, scope models.AdminScope, id string, in CatalogKeyInput,
) (CatalogVerification, error) {
	out := CatalogVerification{}
	if err := access.Admin(s.Models.DB.WithContext(ctx), actor); err != nil {
		return out, err
	}
	preset, err := s.catalogProvider(scope, id)
	if err != nil {
		return out, err
	}
	conn, err := preset.runtime(in.APIKey)
	if err != nil {
		return out, err
	}
	if !preset.CanVerify {
		return out, ErrProviderCheck
	}
	call, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	available, err := s.verifyCatalogModels(call, preset, conn)
	if err != nil {
		return out, ErrProviderCheck
	}
	checked := time.Now().UTC()
	info := catalogProof{
		Preset: id, Scope: scope, Endpoint: preset.BaseURL, Fingerprint: digest(conn.APIKey),
		Available: available, CheckedAt: checked,
	}
	proof, err := s.Models.SealExecution("catalog-verify:"+actor, info)
	if err != nil {
		return out, err
	}
	return CatalogVerification{
		Verification: base64.RawURLEncoding.EncodeToString(proof), Available: available, CheckedAt: checked,
	}, nil
}

func (s *Service) verifyCatalogModels(
	ctx context.Context, preset CatalogProvider, conn models.RuntimeConnection,
) ([]string, error) {
	all := preset.Provider == "minimax" || preset.Provider == "metaso" || preset.Provider == "vidu"
	var ids map[string]bool
	var err error
	if all {
		err = s.APIMart.Test(ctx, conn)
	} else {
		ids, err = s.APIMart.ModelIDs(ctx, conn)
	}
	if err != nil {
		return nil, err
	}
	keys := []string{}
	for _, m := range preset.Models {
		if all || ids[strings.ToLower(m.UpstreamModel)] {
			keys = append(keys, m.Key)
		}
	}
	return keys, nil
}

func (s *Service) catalogCheckedAt(
	actor string, scope models.AdminScope, preset CatalogProvider, in CatalogInstallInput,
) (*time.Time, error) {
	if in.Verification == "" {
		return nil, nil
	}
	raw, err := base64.RawURLEncoding.DecodeString(in.Verification)
	if err != nil || len(raw) > 16384 {
		return nil, ErrProviderCheck
	}
	var proof catalogProof
	if s.Models.OpenExecution("catalog-verify:"+actor, raw, &proof) != nil ||
		proof.Preset != preset.ID || proof.Scope != scope || proof.Endpoint != preset.BaseURL ||
		proof.Fingerprint != digest(strings.TrimSpace(in.APIKey)) || time.Since(proof.CheckedAt) > 15*time.Minute {
		return nil, ErrProviderCheck
	}
	for _, m := range in.Models {
		if !slices.Contains(proof.Available, m) {
			return nil, ErrProviderCheck
		}
	}
	return &proof.CheckedAt, nil
}

type CatalogQuoteInput struct {
	APIKey     string         `json:"apiKey"`
	Model      string         `json:"model"`
	Parameters map[string]any `json:"parameters"`
}

func (s *Service) CatalogQuote(
	ctx context.Context, actor string, scope models.AdminScope, id string, in CatalogQuoteInput,
) (apimart.AccountQuote, error) {
	out := apimart.AccountQuote{}
	if err := access.Admin(s.Models.DB.WithContext(ctx), actor); err != nil {
		return out, err
	}
	preset, err := s.catalogProvider(scope, id)
	if err != nil {
		return out, err
	}
	if !preset.AccountPricing || s.APIMart == nil {
		return out, ErrSupplierUnavailable
	}
	m, err := preset.model(in.Model)
	if err != nil || !supportedSelector(m.Model.Fields, in.Parameters) {
		return out, models.ErrInvalid
	}
	conn, err := preset.runtime(in.APIKey)
	if err != nil {
		return out, err
	}
	call, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	quote, err := s.APIMart.QuoteAccount(call, conn, APIMartSpec(m.UpstreamModel, in.Parameters))
	if err != nil {
		return out, ErrSupplierUnavailable
	}
	return quote, nil
}

func supportedSelector(fields []models.Field, params map[string]any) bool {
	for key, value := range params {
		index := slices.IndexFunc(fields, func(f models.Field) bool { return f.Key == key })
		if index == -1 || !ValidField(fields[index], value) {
			return false
		}
	}
	return true
}

func digest(key string) string { h := sha256.Sum256([]byte(key)); return hex.EncodeToString(h[:]) }
