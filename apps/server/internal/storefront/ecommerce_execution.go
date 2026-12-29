package storefront

import (
	"context"
	"encoding/json"
	"reflect"

	"gorm.io/gorm/clause"

	"opengencanvas.local/server/internal/models"
)

// ValidateEcommerceSelection runs inside the quote/acceptance transaction. Lock order
// matches model/config writes; the binding cannot change before acceptance commits.
func (s *Service) ValidateEcommerceSelection(
	ctx context.Context, tool string, version *int64, modelID, revision string, parameters map[string]any,
) error {
	if !ValidEcommerceTool(tool) {
		return models.ErrInvalid
	}
	if err := s.DB.Exec("SELECT pg_advisory_xact_lock(?)", int64(749082353)).Error; err != nil {
		return err
	}
	var row EcommerceConfig
	if err := s.DB.Clauses(clause.Locking{Strength: "SHARE"}).First(&row, "tool=?", tool).Error; err != nil {
		return err
	}
	if version == nil || row.Version != *version || row.TemplateRevision != revision ||
		row.ModelID == nil || *row.ModelID != modelID {
		return ErrEcommerceChanged
	}
	if !row.Enabled {
		return ErrEcommerceUnavailable
	}
	if json.Unmarshal([]byte(row.ParametersJSON), &row.Parameters) != nil {
		return models.ErrInvalid
	}
	resolved, err := s.ResolveExecution(ctx, modelID, revision, parameters)
	if err != nil {
		return err
	}
	if !EcommerceModelEligible(ecommerceExecutionModel(resolved), tool) {
		return ErrEcommerceUnavailable
	}
	if len(parameters) != len(row.Parameters) {
		return models.ErrInvalid
	}
	for _, field := range resolved.Model.Fields {
		editable := field.Visual == "ratio" || (row.AllowResolutionSelection && field.Key == "resolution")
		if !editable && !reflect.DeepEqual(parameters[field.Key], row.Parameters[field.Key]) {
			return models.ErrInvalid
		}
	}
	return nil
}
