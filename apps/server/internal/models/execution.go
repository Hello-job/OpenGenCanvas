package models

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"slices"
	"time"
)

type MediaTarget struct {
	Model                       PublicModel
	ConnectionID, UpstreamModel string
	Runtime                     RuntimeConnection
	Protocol                    *MediaProtocol
}

func (s *Directory) PrepareMedia(
	ctx context.Context, id, revision string, parameters map[string]any, avatar bool,
) (MediaTarget, error) {
	if !ValidID(id) {
		return MediaTarget{}, ErrNotFound
	}
	var row Published
	if e := s.DB.WithContext(ctx).First(&row, "id = ? AND (enabled OR ?) AND archived_at IS NULL",
		id, TrialBinding(ctx, id)).Error; e != nil {
		return MediaTarget{}, LookupError(e)
	}
	t, ok := row.definition()
	if !ok || !executable(t) || (t.AvatarMode != "") != avatar {
		return MediaTarget{}, ErrInvalid
	}
	if e := decodeOverrides(&row); e != nil {
		return MediaTarget{}, e
	}
	m, e := EffectiveModel(t, row.Overrides)
	if e != nil {
		return MediaTarget{}, e
	}
	if revision != m.Revision {
		return MediaTarget{}, ErrConflict
	}
	if err := ValidateParameters(m, parameters); err != nil {
		return MediaTarget{}, err
	}
	runtime, e := s.RuntimeConnection(ctx, row.ConnectionID)
	if e != nil {
		return MediaTarget{}, e
	}
	if !t.allowsVideoEndpoint(runtime.BaseURL) {
		return MediaTarget{}, ErrInvalid
	}
	runtime.Provider = t.Provider
	m.ID = row.ID
	m.Name = row.Name
	m.CanGenerate = true
	return MediaTarget{Model: m, ConnectionID: row.ConnectionID,
		UpstreamModel: row.UpstreamVariants.resolve(t.UpstreamModel, parameters),
		Runtime:       runtime, Protocol: t.Execution}, nil
}

func (s *Directory) SealExecution(id string, value any) ([]byte, error) {
	if s.cipher == nil {
		return nil, ErrKey
	}
	raw, e := json.Marshal(value)
	if e != nil {
		return nil, e
	}
	return seal(s.cipher, "execution:"+id, string(raw)), nil
}
func (s *Directory) OpenExecution(id string, data []byte, value any) error {
	if s.cipher == nil {
		return ErrKey
	}
	raw, e := open(s.cipher, "execution:"+id, data)
	if e != nil {
		return e
	}
	if json.Unmarshal(raw, value) != nil {
		return ErrKey
	}
	return nil
}

type TestResult struct {
	OK        bool      `json:"ok"`
	Code      string    `json:"code"`
	CheckedAt time.Time `json:"checkedAt"`
	Version   int64     `json:"version"`
}

func supportsConnectionTest(protocol string) bool {
	switch protocol {
	case "openai-compatible", "apimart", "minimax", "metaso", "vidu", "volcengine", "gemini":
		return true
	default:
		return false
	}
}

func (s *Directory) TestConnection(ctx context.Context, id string, version int64,
	check func(context.Context, RuntimeConnection) error) (TestResult, error) {
	if !ValidID(id) {
		return TestResult{}, ErrNotFound
	}
	var row Connection
	if e := s.DB.WithContext(ctx).First(&row, "id = ?", id).Error; e != nil {
		return TestResult{}, LookupError(e)
	}
	if row.Version != version {
		return TestResult{}, ErrConflict
	}
	if !supportsConnectionTest(row.Provider) {
		return TestResult{}, ErrInvalid
	}
	runtime, e := s.runtime(row)
	if e != nil {
		return TestResult{}, e
	}
	checkCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	if s.Deployment.IsPrivateTarget(runtime.BaseURL) {
		client, err := s.Deployment.Bound(runtime.BaseURL, runtime.APIKey, runtime.Headers)
		if err != nil {
			return TestResult{}, err
		}
		_, e = client.Models(checkCtx)
	} else {
		e = check(checkCtx, runtime)
	}
	result := TestResult{OK: e == nil, CheckedAt: time.Now().UTC(), Version: version}
	if e != nil {
		result.Code = "upstream_unavailable"
		// Only stable machine codes may be stored, never arbitrary upstream error text.
		for _, code := range []string{"outbound_address_blocked", "outbound_dns_failed", "outbound_fake_ip", "upstream_invalid_input", "upstream_unauthorized", "upstream_insufficient_balance", "upstream_rate_limited", "upstream_unavailable", "upstream_invalid_response"} {
			if errors.Is(e, context.Canceled) {
				break
			}
			if e.Error() == code {
				result.Code = code
				break
			}
		}
	}
	updated := s.DB.WithContext(ctx).Model(&Connection{}).Where("id = ? AND version = ?", id, version).Updates(map[string]any{"last_tested_at": result.CheckedAt, "last_test_version": version, "last_test_ok": result.OK, "last_test_error": result.Code})
	if updated.Error != nil {
		return TestResult{}, updated.Error
	}
	if updated.RowsAffected != 1 {
		return TestResult{}, ErrConflict
	}
	return result, nil
}

func ValidateParameters(m PublicModel, parameters map[string]any) error {
	// Older compatible clients omit the two optional image controls. Their
	// frozen protocol already defaults to PNG without a mask.
	if len(parameters) < len(m.Fields) && m.Kind == "image" {
		legacy := map[string]any{}
		for k, v := range parameters {
			legacy[k] = v
		}
		for _, field := range m.Fields {
			if _, exists := legacy[field.Key]; !exists &&
				(field.Key == "outputFormat" && field.Default == "png" ||
					field.Key == "useMask" && field.Default == false) {
				legacy[field.Key] = field.Default
			}
		}
		parameters = legacy
	}
	if len(parameters) != len(m.Fields) {
		return ErrInvalid
	}
	for _, field := range m.Fields {
		value, exists := parameters[field.Key]
		if !exists {
			return ErrInvalid
		}
		if !validParameter(field, value) {
			return ErrInvalid
		}
	}
	if parameters["outputFormat"] == "jpeg" && parameters["background"] == "transparent" {
		return ErrInvalid
	}
	if e := validateMediaCombination(Template{PublicModel: m}, parameters); e != nil {
		return e
	}
	return nil
}

func validParameter(field Field, value any) bool {
	valid := false
	if field.Kind == "choices" {
		valid = customImageSize(field, value) || slices.ContainsFunc(field.Options, func(option Option) bool {
			return reflect.DeepEqual(value, option.Value)
		})
	} else if n, ok := value.(float64); ok && field.Min != nil && field.Max != nil && field.Step != nil {
		valid = finite(n) && n >= *field.Min && n <= *field.Max && Aligned(n, *field.Min, *field.Step)
	}
	return valid
}
