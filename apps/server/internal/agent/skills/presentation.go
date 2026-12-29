package skills

import (
	"context"
	"errors"
	"net/url"
	"path"
	"strings"
	"time"
	"unicode/utf8"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/auth"
)

var (
	ErrPresentationInvalid  = errors.New("invalid_skill_presentation")
	ErrPresentationConflict = errors.New("skill_presentation_changed")
)

// Presentation is display-only. Instruction revisions and accepted run snapshots remain immutable.
type Presentation struct {
	SkillID     string    `json:"-" gorm:"primaryKey"`
	Description string    `json:"description"`
	CoverURL    string    `json:"coverUrl"`
	Category    string    `json:"category"`
	Featured    bool      `json:"featured"`
	Version     int64     `json:"version"`
	UpdatedBy   string    `json:"-"`
	UpdatedAt   time.Time `json:"-"`
}

func (Presentation) TableName() string { return "creative_skill_presentations" }

type DisplaySkill struct {
	Skill
	CoverURL string `json:"coverUrl"`
	Category string `json:"category"`
	Featured bool   `json:"featured"`
}

type AdminSkill struct {
	DisplaySkill
	Version int64 `json:"version"`
}

type PresentationService struct{ DB *gorm.DB }

func defaults(skill Skill) Presentation {
	p := Presentation{SkillID: skill.ID, Description: skill.Description, Category: "general"}
	for _, definition := range registry {
		if definition.ID == skill.ID && definition.Category != "" {
			p.Category, p.CoverURL = definition.Category, definition.CoverURL
			return p
		}
	}
	switch {
	case skill.ID == "ecommerce-image":
		p.Category, p.CoverURL, p.Featured = "ecommerce", "/skill-covers/ecommerce-studio.png", true
		p.Description = "根据商品图片与营销需求，规划主图、卖点图、细节图和场景图，统一视觉风格并生成电商套图。"
	case strings.HasPrefix(skill.ID, "ecommerce-") || strings.Contains(skill.Name, "电商") ||
		strings.Contains(skill.Name, "产品") || strings.Contains(skill.Name, "商品"):
		p.Category = "ecommerce"
	case strings.Contains(skill.Name, "动画") || strings.Contains(skill.Name, "二次元") || strings.Contains(skill.Name, "国漫"):
		p.Category = "animation"
	case strings.Contains(skill.Name, "剧") || strings.Contains(skill.Name, "人物") || strings.Contains(skill.Name, "角色"):
		p.Category = "drama"
	case strings.Contains(skill.Name, "影视") || strings.Contains(skill.Name, "分镜") || strings.Contains(skill.Name, "视频") || strings.Contains(skill.Name, "镜头"):
		p.Category = "film"
	}
	return p
}

func display(skill Skill, p Presentation) DisplaySkill {
	skill.Description = p.Description
	return DisplaySkill{Skill: skill, CoverURL: p.CoverURL, Category: p.Category, Featured: p.Featured}
}

func (s PresentationService) Catalog(ctx context.Context) ([]AdminSkill, error) {
	var overrides []Presentation
	if e := s.DB.WithContext(ctx).Find(&overrides).Error; e != nil {
		return nil, e
	}
	byID := make(map[string]Presentation, len(overrides))
	for _, p := range overrides {
		byID[p.SkillID] = p
	}
	result := make([]AdminSkill, 0, len(registry))
	for _, skill := range Catalog() {
		p, ok := byID[skill.ID]
		if !ok {
			p = defaults(skill)
		}
		result = append(result, AdminSkill{DisplaySkill: display(skill, p), Version: p.Version})
	}
	return result, nil
}

func validCover(raw string) bool {
	if raw == "" {
		return true
	}
	if len(raw) > 2048 || strings.ContainsAny(raw, "\\\r\n\t") {
		return false
	}
	u, e := url.Parse(raw)
	if e != nil || u.User != nil || u.Fragment != "" || u.RawQuery != "" {
		return false
	}
	// Project-owned covers or public HTTPS images only. No authenticated/signed URLs.
	if u.Scheme == "" {
		return u.Host == "" && strings.HasPrefix(u.Path, "/skill-covers/") && path.Clean(u.Path) == u.Path && !strings.Contains(u.Path, "%")
	}
	return u.Scheme == "https" && u.Hostname() != "" && !strings.ContainsAny(u.Host, " @")
}

func (s PresentationService) Update(ctx context.Context, actor, id string, in Presentation) (AdminSkill, error) {
	var selected *Skill
	for _, skill := range Catalog() {
		if skill.ID == id {
			selected = &skill
			break
		}
	}
	if selected == nil {
		return AdminSkill{}, ErrNotFound
	}
	in.Description, in.CoverURL = strings.TrimSpace(in.Description), strings.TrimSpace(in.CoverURL)
	if in.Version < 0 || in.Version > 1<<53-2 || !utf8.ValidString(in.Description) || utf8.RuneCountInString(in.Description) > 1000 || in.Description == "" || !validCover(in.CoverURL) {
		return AdminSkill{}, ErrPresentationInvalid
	}
	switch in.Category {
	case "general", "drama", "film", "animation", "ecommerce", "packaging", "ip":
	default:
		return AdminSkill{}, ErrPresentationInvalid
	}
	e := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var admin auth.User
		if e := tx.Clauses(clause.Locking{Strength: "SHARE"}).First(&admin, "id = ? AND role = 'admin' AND NOT disabled", actor).Error; e != nil {
			if errors.Is(e, gorm.ErrRecordNotFound) {
				return auth.ErrForbidden
			}
			return e
		}
		in.SkillID, in.UpdatedBy, in.UpdatedAt = id, actor, time.Now().UTC()
		version := in.Version
		in.Version++
		var result *gorm.DB
		if version == 0 {
			result = tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&in)
		} else {
			result = tx.Model(&Presentation{}).Where("skill_id = ? AND version = ?", id, version).Select("description", "cover_url", "category", "featured", "version", "updated_by", "updated_at").Updates(&in)
		}
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrPresentationConflict
		}
		return nil
	})
	if e != nil {
		return AdminSkill{}, e
	}
	return AdminSkill{DisplaySkill: display(*selected, in), Version: in.Version}, nil
}
