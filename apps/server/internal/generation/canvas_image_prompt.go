package generation

import (
	"context"
	"strings"

	"opengencanvas.local/server/internal/imagetools"
	"opengencanvas.local/server/internal/storefront"
)

// Only the user-facing prompt/marker is stored on the public task. The private
// resolved prompt is sealed with the model revision and reused after a restart.
func canvasImagePrompt(in Input, kind string, model storefront.Execution) (string, error) {
	if in.canvasBatchSize > model.Model.MaxCanvasOutputs {
		return "", ErrInvalid
	}
	prompt := in.Prompt
	if r := in.ImageRecipe; r != nil {
		if kind != "image" || in.CanvasID == "" {
			return "", ErrInvalid
		}
		var err error
		prompt, err = r.Resolve(in.Prompt, len(in.InputAssetIDs))
		if err != nil {
			return "", ErrInvalid
		}
	}
	if in.ImageRecipe != nil && in.ImageRecipe.Style != nil {
		selection := in.ImageRecipe.Style
		found := false
		for _, s := range imageStyles {
			if s.ID == selection.ID {
				if s.Revision != selection.Revision {
					return "", ErrStyleChanged
				}
				prompt = strings.Replace(s.PromptTemplate, "{prompt}", prompt, 1)
				found = true
				break
			}
		}
		if !found {
			return "", ErrStyleInvalid
		}
	}
	if err := model.ValidateInput(prompt, len(in.InputAssetIDs), len(in.InputVideoAssetIDs)); err != nil {
		return "", err
	}
	if in.ImageRecipe == nil {
		return "", nil
	}
	return prompt, nil
}
func frozenImagePrompt(t Task, saved runtimeSnapshot) string {
	if saved.ImagePrompt != "" {
		return saved.ImagePrompt
	}
	return t.Prompt
}

func (s *Service) referencePixels(ctx context.Context, task Task, id string) ([]byte, string, string) {
	asset, err := s.frozenAsset(ctx, task.ScopeID, "image", id)
	if err != nil {
		return nil, "", "invalid_image_asset"
	}
	raw, err := s.Storage.ReadObject(ctx, asset.StorageProfileID, asset.StorageKey)
	if err != nil {
		return nil, "", "image_asset_unavailable"
	}
	pixels, mime, err := imagetools.ReferencePNG(raw, asset.ContentType)
	if err != nil {
		return nil, "", "invalid_image_asset"
	}
	return pixels, mime, ""
}
