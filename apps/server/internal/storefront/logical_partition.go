package storefront

import (
	"math"
	"reflect"
	"slices"

	"opengencanvas.local/server/internal/models"
)

// All eligibility predicates compare finite choices, aligned interval bounds,
// or exact values. Group indistinguishable values before checking combinations.
// This keeps a 0..100000 slider cheap and still tests the single priced point.
type fieldPart struct {
	sample any
	bounds models.ParameterOverride
}

type fieldTests struct {
	sets             [][]any
	intervalsToCheck [][2]float64
}

func (t *fieldTests) add(set []any) {
	if len(set) > 0 {
		t.sets = append(t.sets, set)
	}
}

func (t *fieldTests) include(key string, m models.PublicModel) {
	for _, f := range m.Fields {
		if f.Key != key {
			continue
		}
		if f.Min != nil && f.Max != nil {
			t.intervalsToCheck = append(t.intervalsToCheck, [2]float64{*f.Min, *f.Max})
		}
		var values []any
		for _, o := range f.Options {
			values = append(values, o.Value)
		}
		t.add(values)
	}
	for _, r := range m.Rules {
		if v, ok := r.When[key]; ok {
			t.add([]any{v})
		}
		t.add(r.Allowed[key])
	}
	for _, v := range m.Variants {
		o := v.Fields[key]
		t.add(o.Allowed)
		if o.Min != nil && o.Max != nil {
			t.intervalsToCheck = append(t.intervalsToCheck, [2]float64{*o.Min, *o.Max})
		}
	}
}

func partitionFields(m models.PublicModel, sources []coverageSource) ([][]fieldPart, error) {
	count := (m.MaxImages - m.MinImages + 1) * (m.MaxVideos - m.MinVideos + 1)
	parts := make([][]fieldPart, len(m.Fields))
	for i, f := range m.Fields {
		var tests fieldTests
		tests.include(f.Key, m)
		for _, s := range sources {
			tests.include(f.Key, s.d.PublicModel)
			for _, r := range s.price.coverageRules() {
				if v, ok := r.When[f.Key]; ok {
					tests.add([]any{v})
				}
			}
		}
		if f.Kind == "range" {
			parts[i] = tests.intervals(f)
		} else {
			parts[i] = tests.choices(f)
		}
		// Reject an unprovable publication, never sample a subset and advertise it.
		if len(parts[i]) == 0 || count > 8192/len(parts[i]) {
			return nil, errExcessCoverage
		}
		count *= len(parts[i])
	}
	return parts, nil
}

func (t fieldTests) choices(f models.Field) []fieldPart {
	groups := map[string]int{}
	var out []fieldPart
	for _, o := range f.Options {
		key := make([]byte, len(t.sets))
		for i, set := range t.sets {
			if slices.ContainsFunc(set, func(v any) bool { return reflect.DeepEqual(v, o.Value) }) {
				key[i] = 1
			}
		}
		index, ok := groups[string(key)]
		if !ok {
			index = len(out)
			groups[string(key)] = index
			out = append(out, fieldPart{sample: o.Value})
		}
		p := &out[index]
		p.bounds.Allowed = append(p.bounds.Allowed, o.Value)
		if reflect.DeepEqual(o.Value, f.Default) {
			p.sample = o.Value
		}
	}
	return out
}

func (t fieldTests) intervals(f models.Field) []fieldPart {
	if f.Min == nil || f.Max == nil || f.Step == nil || *f.Step <= 0 {
		return nil
	}
	t.addExactCuts()
	last := math.Round((*f.Max - *f.Min) / *f.Step)
	return t.split(f, last)
}
func (t *fieldTests) addExactCuts() {
	for _, set := range t.sets {
		for _, v := range set {
			if x, ok := v.(float64); ok {
				t.intervalsToCheck = append(t.intervalsToCheck, [2]float64{x, x})
			}
		}
	}
}
func (t fieldTests) split(f models.Field, last float64) []fieldPart {
	if last > 1<<52 {
		return nil
	}
	cuts := []float64{0, last + 1}
	exact := map[float64]float64{0: *f.Min, last: *f.Max}
	for _, bounds := range t.intervalsToCheck {
		for i, x := range bounds {
			if x < *f.Min || x > *f.Max {
				continue
			}
			k := math.Round((x - *f.Min) / *f.Step)
			if models.Aligned(x, *f.Min, *f.Step) {
				exact[k] = x
				cuts = append(cuts, k+float64(i))
			} else {
				cuts = append(cuts, math.Ceil((x-*f.Min) / *f.Step))
			}
		}
	}
	slices.Sort(cuts)
	cuts = slices.Compact(cuts)
	value := func(k float64) float64 {
		if x, ok := exact[k]; ok {
			return x
		}
		return *f.Min + k*(*f.Step)
	}
	var out []fieldPart
	for i, k := range cuts[1:] {
		lo, hi := value(cuts[i]), value(k-1)
		sample := lo
		if x, ok := f.Default.(float64); ok && x >= lo && x <= hi {
			sample = x
		}
		out = append(out, fieldPart{sample: sample, bounds: models.ParameterOverride{Min: &lo, Max: &hi}})
	}
	return out
}

func compatibleRange(a, b models.Field) bool {
	return a.Min != nil && a.Max != nil && a.Step != nil && b.Min != nil && b.Max != nil && b.Step != nil &&
		*a.Step == *b.Step && models.Aligned(*a.Min, *b.Min, *a.Step)
}

func compatibleRanges(a, b models.PublicModel) bool {
	for _, f := range a.Fields {
		if f.Kind == "range" && !slices.ContainsFunc(b.Fields, func(other models.Field) bool {
			return f.Key == other.Key && other.Kind == "range" && compatibleRange(f, other)
		}) {
			return false
		}
	}
	return true
}
