package models

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"math"
	"reflect"
	"slices"
	"strings"
)

type ParameterOverride struct {
	Default any      `json:"default,omitempty"`
	Allowed []any    `json:"allowed,omitempty"`
	Min     *float64 `json:"min,omitempty"`
	Max     *float64 `json:"max,omitempty"`
}

func decodeOverrides(row *Published) error {
	row.Overrides = map[string]ParameterOverride{}
	if row.OverridesJSON == "" {
		return nil
	}
	if json.Unmarshal([]byte(row.OverridesJSON), &row.Overrides) != nil || row.Overrides == nil {
		return ErrInvalid
	}
	return nil
}
func applyOverrides(row *Published, input *map[string]ParameterOverride, t Template) error {
	if e := decodeOverrides(row); e != nil {
		return e
	}
	if input != nil {
		row.Overrides = *input
		if row.Overrides == nil {
			return ErrInvalid
		}
	}
	model, e := EffectiveModel(t, row.Overrides)
	if e != nil {
		return e
	}
	if e := row.UpstreamVariants.validate(model); e != nil {
		return e
	}
	raw, e := json.Marshal(row.Overrides)
	if e != nil {
		return ErrInvalid
	}
	row.OverridesJSON = string(raw)
	return nil
}
func finite(v float64) bool { return !math.IsNaN(v) && !math.IsInf(v, 0) }
func Aligned(value, min, step float64) bool {
	return math.Abs((value-min)/step-math.Round((value-min)/step)) < 1e-8
}
func EffectiveModel(t Template, overrides map[string]ParameterOverride) (PublicModel, error) {
	result := t.PublicModel
	result.Fields = t.copyFields()
	known := map[string]bool{}
	for i, field := range result.Fields {
		known[field.Key] = true
		o, exists := overrides[field.Key]
		if !exists {
			continue
		}
		if o.Default != nil {
			field.Default = o.Default
		}
		switch field.Kind {
		case "choices":
			if !narrowChoices(&field, o) {
				return PublicModel{}, ErrInvalid
			}
		case "range":
			if !narrowRange(&field, o) {
				return PublicModel{}, ErrInvalid
			}
		default:
			return PublicModel{}, ErrInvalid
		}
		result.Fields[i] = field
	}
	for key := range overrides {
		if !known[key] {
			return PublicModel{}, ErrInvalid
		}
	}
	defaults := map[string]any{}
	for _, f := range result.Fields {
		defaults[f.Key] = f.Default
	}
	if err := validateMediaCombination(t, defaults); err != nil {
		return PublicModel{}, err
	}
	before, _ := json.Marshal(t.Fields)
	after, _ := json.Marshal(result.Fields)
	if string(before) != string(after) {
		sum := sha256.Sum256(after)
		result.Revision = t.Revision + ":" + hex.EncodeToString(sum[:8])
	}
	return result, nil
}

// Keep legacy empty-field revisions stable. New bindings encode an empty list for the public contract.
func (t Template) copyFields() []Field {
	if len(t.Fields) == 0 && (strings.HasPrefix(t.ID, "custom:") || t.Execution.SynchronousImage()) {
		return []Field{}
	}
	return append([]Field(nil), t.Fields...)
}

func optionIndex(options []Option, value any) int {
	return slices.IndexFunc(options, func(o Option) bool { return reflect.DeepEqual(o.Value, value) })
}

func narrowChoices(field *Field, o ParameterOverride) bool {
	if o.Min != nil || o.Max != nil {
		return false
	}
	if o.Allowed != nil {
		options := make([]Option, 0, len(o.Allowed))
		seen := make(map[int]bool)
		for _, value := range o.Allowed {
			index := optionIndex(field.Options, value)
			if index < 0 || seen[index] {
				return false
			}
			seen[index] = true
			options = append(options, field.Options[index])
		}
		field.Options = options
	}
	return optionIndex(field.Options, field.Default) >= 0
}

func narrowRange(field *Field, o ParameterOverride) bool {
	if o.Allowed != nil || field.Min == nil || field.Max == nil || field.Step == nil {
		return false
	}
	min, max, step := *field.Min, *field.Max, *field.Step
	if o.Min != nil {
		if !finite(*o.Min) || *o.Min < min || !Aligned(*o.Min, min, step) {
			return false
		}
		min = *o.Min
	}
	if o.Max != nil {
		if !finite(*o.Max) || *o.Max > max || !Aligned(*o.Max, *field.Min, step) {
			return false
		}
		max = *o.Max
	}
	value, ok := field.Default.(float64)
	if min > max || !ok || !finite(value) || value < min || value > max || !Aligned(value, min, step) {
		return false
	}
	field.Min, field.Max = &min, &max
	return true
}
