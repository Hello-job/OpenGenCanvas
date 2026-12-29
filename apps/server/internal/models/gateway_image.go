package models

import (
	"context"
	"fmt"
	"slices"
	"strings"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/newapi"
)

const GatewayImageModel = "gemini-2.5-flash-image"
const GatewayImageTemplateID = "new-api:" + GatewayImageModel
const GatewayImageRevision = "gateway-image-chat-v1"

func gptImage26Template(variant, name, revision string) Template {
	model := "gpt-image-2.6-" + variant
	return Template{
		PublicModel: PublicModel{
			ID: "openai-compatible:" + model, Revision: revision,
			Name: name, Kind: "image", Icon: "openai",
			MaxCanvasOutputs: 1,
			Fields: []Field{
				{Key: "size", Label: "尺寸", Kind: "choices", Default: "1024x1024", Options: gptImageFlareSizes()},
				{Key: "quality", Label: "质量", Kind: "choices", Default: "medium", Options: []Option{
					{Value: "low", Label: "低"},
					{Value: "medium", Label: "中"},
					{Value: "high", Label: "高"},
					{Value: "xhigh", Label: "超高"},
					{Value: "max", Label: "最高"},
					{Value: "auto", Label: "自动"},
				}},
				{Key: "outputFormat", Label: "输出格式", Kind: "choices", Default: "png",
					Options: []Option{{Value: "png", Label: "PNG"}, {Value: "jpeg", Label: "JPEG"}}},
				{Key: "useMask", Label: "末张图作为蒙版", Kind: "choices", Default: false,
					Options: []Option{{Value: false, Label: "关闭"}, {Value: true, Label: "开启"}}},
				{Key: "background", Label: "图片背景", Kind: "choices", Default: "opaque", Options: []Option{
					{Value: "opaque", Label: "不透明背景"},
					{Value: "transparent", Label: "透明背景"},
				}},
			},
		},
		Provider: "openai-compatible", UpstreamModel: model, Adapter: "openai-images",
		Source: "https://developers.openai.com/api/reference/resources/images/methods/generate",
		Execution: &MediaProtocol{
			OpenAIImage: true, MaxImages: 4, Path: "/images/generations", PromptLimit: 10000,
			Parameters: map[string]string{
				"size": "size", "quality": "quality", "background": "background",
				"outputFormat": "outputFormat", "useMask": "useMask"},
		},
	}
}

// These presets use exact ratios with both edges aligned to the OpenAI Images pixel grid.
func gptImageFlareSizes() []Option {
	presets := []struct {
		ratio string
		sizes [3]string
	}{
		{"1:1", [3]string{"1024x1024", "2048x2048", "2880x2880"}},
		{"3:2", [3]string{"1536x1024", "2016x1344", "3504x2336"}},
		{"2:3", [3]string{"1024x1536", "1344x2016", "2336x3504"}},
		{"4:3", [3]string{"1024x768", "2048x1536", "3264x2448"}},
		{"3:4", [3]string{"768x1024", "1536x2048", "2448x3264"}},
		{"5:4", [3]string{"1280x1024", "2560x2048", "3200x2560"}},
		{"4:5", [3]string{"1024x1280", "2048x2560", "2560x3200"}},
		{"16:9", [3]string{"1536x864", "2048x1152", "3840x2160"}},
		{"9:16", [3]string{"864x1536", "1152x2048", "2160x3840"}},
		{"2:1", [3]string{"2048x1024", "2688x1344", "3840x1920"}},
		{"1:2", [3]string{"1024x2048", "1344x2688", "1920x3840"}},
		{"21:9", [3]string{"2016x864", "2688x1152", "3808x1632"}},
		{"9:21", [3]string{"864x2016", "1152x2688", "1632x3808"}},
		{"3:1", [3]string{"1536x512", "3072x1024", "3840x1280"}},
		{"1:3", [3]string{"512x1536", "1024x3072", "1280x3840"}},
	}
	resolutions := [3]string{"1K", "2K", "4K"}
	options := make([]Option, 0, len(resolutions)*len(presets)+1)
	for i, resolution := range resolutions {
		for _, preset := range presets {
			size := preset.sizes[i]
			options = append(options, Option{
				Value: size, Label: preset.ratio + " · " + resolution + " · " + strings.Replace(size, "x", " × ", 1),
				ImageSize: &ImageSizePreset{Ratio: preset.ratio, Resolution: resolution},
			})
		}
	}
	return append(options, Option{Value: "auto", Label: "自动"})
}

func gatewayImageTemplate() Template {
	return Template{PublicModel: PublicModel{ID: GatewayImageTemplateID, Revision: GatewayImageRevision,
		Name: GatewayImageModel, Kind: "image", Icon: "gemini", Fields: []Field{}, MaxCanvasOutputs: 1},
		Provider: "openai-compatible", UpstreamModel: GatewayImageModel, Adapter: "chat-image",
		Execution: &MediaProtocol{ChatImage: true, Path: "/chat/completions", PromptLimit: 10000}}
}

func (s *Directory) SyncGatewayImage(ctx context.Context, entries []newapi.Model) (*Published, error) {
	visible := slices.ContainsFunc(entries, func(m newapi.Model) bool {
		return m.ID == GatewayImageModel && slices.Contains(m.Endpoints, "openai")
	})
	tx := s.DB.WithContext(ctx)
	var row Published
	q := tx.Where("connection_id=? AND template_id=? AND archived_at IS NULL",
		GatewayConnectionID, GatewayImageTemplateID).
		Limit(1).Find(&row)
	if q.Error != nil {
		return nil, q.Error
	}
	switch {
	case q.RowsAffected == 0 && !visible:
		return nil, nil
	case q.RowsAffected == 0:
		row = Published{ID: NewID(), ConnectionID: GatewayConnectionID, TemplateID: GatewayImageTemplateID,
			Name:    GatewayImageModel,
			Enabled: true, Version: 1, OverridesJSON: "{}"}
		if err := tx.Create(&row).Error; err != nil {
			return nil, err
		}
	case row.AdminManaged && !row.Enabled:
		return nil, nil
	case !row.AdminManaged && row.Enabled != visible:
		updates := map[string]any{"enabled": visible, "version": gorm.Expr("version+1")}
		if err := tx.Model(&row).Updates(updates).Error; err != nil {
			return nil, err
		}
	}
	if !visible {
		return nil, nil
	}
	return &row, nil
}

// Only the full reviewed size picker accepts exact pixel dimensions. A channel
// with a restricted set of presets retains its allowlist.
func customImageSize(field Field, value any) bool {
	if field.Key != "size" || len(field.Options) != 46 || field.Options[0].ImageSize == nil {
		return false
	}
	raw, ok := value.(string)
	if !ok || len(raw) > 9 {
		return false
	}
	var w, h int
	if _, err := fmt.Sscanf(raw, "%dx%d", &w, &h); err != nil || fmt.Sprintf("%dx%d", w, h) != raw {
		return false
	}
	return w > 0 && h > 0 && w%16 == 0 && h%16 == 0 && max(w, h) <= 3840 &&
		w*h >= 655360 && w*h <= 8294400 && max(w, h) <= 3*min(w, h)
}
