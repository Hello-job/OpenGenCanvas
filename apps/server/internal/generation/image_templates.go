package generation

import (
	"context"
	"encoding/json"
	"errors"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"regexp"
	"strings"
	"time"
)

type ImageTemplateVariable struct {
	Key          string   `json:"key"`
	Label        string   `json:"label"`
	DefaultValue string   `json:"defaultValue"`
	Required     bool     `json:"required"`
	Options      []string `json:"options"`
}
type ImageTemplate struct {
	ID            string                  `json:"id"`
	Name          string                  `json:"name"`
	Category      string                  `json:"category"`
	Revision      string                  `json:"revision"`
	Prompt        string                  `json:"prompt"`
	ProductTool   string                  `json:"productTool,omitempty"`
	PreviewURL    string                  `json:"previewUrl"`
	DefaultPrompt string                  `json:"defaultPrompt,omitempty"`
	DefaultCount  int                     `json:"defaultCount,omitempty"`
	MinReferences int                     `json:"minReferences"`
	MaxReferences int                     `json:"maxReferences,omitempty"`
	Variables     []ImageTemplateVariable `json:"variables,omitempty"`
}
type ImageRemakeReference struct {
	AssetID string `json:"assetId"`
	Preset  string `json:"preset,omitempty"`
}

var imageRemakeTemplate = ImageTemplate{
	ID: "image-remake", Name: "图片复刻", Category: "photography", Revision: "image-remake-v1",
	Prompt: "借鉴第一张参考图的构图、光线、色彩与创意，" +
		"用后续图片中的主体重新创作。保留主体的外观和身份，仅使用用户要求的文字。",
	PreviewURL: "/image-styles/punk-collage.webp", DefaultCount: 1, MinReferences: 2, MaxReferences: 4,
}

type ImageTemplateTaskSnapshot struct {
	Targets         []ImageAdaptationTarget `json:"targets,omitempty"`
	TargetIndex     int                     `json:"targetIndex,omitempty"`
	RemakeReference *ImageRemakeReference   `json:"remakeReference,omitempty"`
	ImageTemplate
	Values map[string]string `json:"values,omitempty"`
}

type ImageTemplateRevision struct {
	Revision     string        `json:"revision" gorm:"primaryKey"`
	TemplateID   string        `json:"templateId"`
	SnapshotJSON string        `json:"-" gorm:"column:snapshot;type:jsonb"`
	Snapshot     ImageTemplate `json:"snapshot" gorm:"-"`
	PublishedBy  *string       `json:"-"`
	PublishedAt  time.Time     `json:"publishedAt"`
}

func (ImageTemplateRevision) TableName() string { return "image_template_revisions" }
func (s *Service) ImageTemplates(ctx context.Context) ([]ImageTemplate, error) {
	var out []ImageTemplate
	var rows []ImageTemplateRevision
	err := s.DB.ORM.WithContext(ctx).Table("image_template_revisions r").Select("r.*").
		Joins("JOIN image_template_configs c ON c.published_revision=r.revision AND c.id=r.template_id").
		Where("c.enabled=true").Order("c.published_sort_order,c.id").Find(&rows).Error
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		var value ImageTemplate
		if err := json.Unmarshal([]byte(row.SnapshotJSON), &value); err != nil {
			return nil, err
		}
		out = append(out, value)
	}
	return append(out, dedicatedImageTemplates...), nil
}
func imageTemplate(tx *gorm.DB, id string) (ImageTemplate, error) {
	if t, ok := dedicatedImageTemplate(id); ok {
		return t, nil
	}
	if id == "free" {
		return ImageTemplate{ID: "free",
				Name:          "自由创作",
				Category:      "photography",
				Revision:      "free-v1",
				DefaultCount:  1,
				MaxReferences: 4},
			nil
	}
	var row ImageTemplateConfig
	err := tx.Clauses(clause.Locking{Strength: "SHARE"}).Where("id=? AND enabled=true", id).First(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return ImageTemplate{}, ErrStyleChanged
	}
	if err != nil {
		return ImageTemplate{}, err
	}
	if row.PublishedRevision == nil {
		return ImageTemplate{}, ErrStyleChanged
	}
	var published ImageTemplateRevision
	if err := tx.First(&published, "revision=? AND template_id=?", *row.PublishedRevision, id).Error; err != nil {
		return ImageTemplate{}, err
	}
	var out ImageTemplate
	err = json.Unmarshal([]byte(published.SnapshotJSON), &out)
	return out, err
}

var templateVariablePattern = regexp.MustCompile(`\{\{([a-z][a-z0-9_]{0,31})\}\}`)
var templateKeyPattern = regexp.MustCompile(`^[a-z][a-z0-9_]{0,31}$`)

func imageTemplatePrefix(t ImageTemplate, values map[string]string) (string, error) {
	if len(values) > len(t.Variables) {
		return "", ErrInvalid
	}
	resolved := map[string]string{}
	for _, field := range t.Variables {
		value, exists := values[field.Key]
		if !exists {
			value = field.DefaultValue
		}
		if len([]rune(value)) > 2000 || (field.Required && strings.TrimSpace(value) == "") {
			return "", ErrInvalid
		}
		if len(field.Options) > 0 && value != "" {
			found := false
			for _, option := range field.Options {
				if value == option {
					found = true
				}
			}
			if !found {
				return "", ErrInvalid
			}
		}
		resolved[field.Key] = value
	}
	for key := range values {
		if _, ok := resolved[key]; !ok {
			return "", ErrInvalid
		}
	}
	return templateVariablePattern.ReplaceAllStringFunc(t.Prompt,
			func(token string) string { return resolved[token[2:len(token)-2]] }),
		nil
}
