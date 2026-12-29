package credits

import (
	"context"
	"encoding/json"
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/sales"
	"strings"
	"unicode/utf8"
)

type SalesUser struct {
	sales.Member
	Email string `json:"email"`
}
type SalesChannel struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}
type SalesDirectory struct {
	Platform sales.Platform `json:"platform"`
	Channels []SalesChannel `json:"channels"`
	Groups   []sales.Group  `json:"groups"`
	Users    []SalesUser    `json:"users"`
	Total    int64          `json:"total"`
}

func (s *Service) SalesDirectory(ctx context.Context, actor, search string, offset int) (SalesDirectory, error) {
	out := SalesDirectory{Channels: []SalesChannel{}, Users: []SalesUser{}, Groups: []sales.Group{}}
	tx := s.DB.WithContext(ctx)
	if err := admin(tx, actor); err != nil {
		return out, err
	}
	if len(search) > 320 || offset < 0 {
		return out, ErrInvalid
	}
	if err := tx.Take(&out.Platform).Error; err != nil {
		return out, err
	}
	if err := tx.Order("name,id").Find(&out.Groups).Error; err != nil {
		return out, err
	}
	if err := tx.Table("provider_connections").Select("id,name").
		Where("deleted_at IS NULL").Order("name,id").Scan(&out.Channels).Error; err != nil {
		return out, err
	}
	q := tx.Table("users u").Joins("LEFT JOIN sales_members m ON m.user_id=u.id").
		Where("strpos(lower(u.email),lower(?))>0 OR u.id=?", search, search)
	if err := q.Count(&out.Total).Error; err != nil {
		return out, err
	}
	err := q.Select("u.id AS user_id,u.email,coalesce(m.group_id,'default') AS group_id," +
		"coalesce(m.version,0) AS version").
		Order("u.email").Offset(offset).Limit(20).Scan(&out.Users).Error
	return out, err
}
func validSalesRate(v string) bool {
	if v == "" {
		return true
	}
	n, err := amount(v, false)
	return err == nil && n > 0
}
func validateGroup(tx *gorm.DB, g sales.Group) error {
	if g.Name == "" || utf8.RuneCountInString(g.Name) > 80 || g.MultiplierBPS < 1 || g.MultiplierBPS > 1000000 ||
		!validSalesRate(g.PointsPerCNY) || !validSalesRate(g.PointsPerUSD) || g.Models == nil || g.Channels == nil ||
		len(g.Models) > 2000 || len(g.Channels) > 2000 || (g.AllChannels && len(g.Channels) > 0) {
		return ErrInvalid
	}
	ids := make([]string, 0, len(g.Models))
	for id, x := range g.Models {
		if x.MultiplierBPS < 0 || x.MultiplierBPS > 1000000 || !validSalesRate(x.PointsPerCNY) ||
			!validSalesRate(x.PointsPerUSD) ||
			(x.MultiplierBPS == 0 && x.PointsPerCNY == "" && x.PointsPerUSD == "") {
			return ErrInvalid
		}
		ids = append(ids, id)
	}
	for table, keys := range map[string][]string{"published_models": ids, "provider_connections": g.Channels} {
		if len(keys) == 0 {
			continue
		}
		for _, id := range keys {
			if !validID(id) {
				return ErrInvalid
			}
		}
		var count int64
		if err := tx.Table(table).Where("id IN ?", keys).Count(&count).Error; err != nil {
			return err
		}
		if count != int64(len(keys)) {
			return ErrInvalid
		}
	}
	return nil
}
func salesWrite(tx *gorm.DB, actor string) error {
	if err := admin(tx, actor); err != nil {
		return err
	}
	return sales.Lock(tx, true)
}
func salesAudit(tx *gorm.DB, actor, subject string, value any) error {
	raw, err := json.Marshal(value)
	if err != nil {
		return err
	}
	return tx.Table("sales_changes").Create(map[string]any{"actor_id": actor, "subject": subject,
		"revision": string(raw)}).Error
}
func (s *Service) SaveSalesGroup(ctx context.Context, actor string, g sales.Group, remove bool) (sales.Group, error) {
	g.Name = strings.TrimSpace(g.Name)
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := salesWrite(tx, actor); err != nil {
			return err
		}
		if remove {
			return deleteGroup(tx, actor, g)
		}
		if err := validateGroup(tx, g); err != nil {
			return err
		}
		var count int64
		if err := tx.Model(&sales.Group{}).Where("name=? AND id<>?", g.Name, g.ID).Count(&count).Error; err != nil {
			return err
		}
		if count > 0 {
			return ErrConflict
		}
		if g.ID == "" && g.Version == 0 {
			g.ID = newID()
			g.Version = 1
			if err := tx.Create(&g).Error; err != nil {
				return err
			}
		} else {
			g.Version++
			q := tx.Model(&sales.Group{}).Where("id=? AND version=?", g.ID, g.Version-1).
				Select("*").Omit("id").Updates(&g)
			if q.Error != nil {
				return q.Error
			}
			if q.RowsAffected != 1 {
				return ErrConflict
			}
		}
		return salesAudit(tx, actor, "group:"+g.ID, g)
	})
	return g, err
}
func (s *Service) AssignGroup(ctx context.Context, actor string, m sales.Member) (sales.Member, error) {
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := salesWrite(tx, actor); err != nil {
			return err
		}
		for table, id := range map[string]string{"users": m.UserID, "sales_groups": m.GroupID} {
			var n int64
			if err := tx.Table(table).Where("id=?", id).Count(&n).Error; err != nil {
				return err
			}
			if n != 1 {
				return ErrConflict
			}
		}
		var old []sales.Member
		if err := tx.Where("user_id=?", m.UserID).Find(&old).Error; err != nil {
			return err
		}
		if len(old) == 0 && m.Version != 0 || len(old) > 0 && old[0].Version != m.Version {
			return ErrConflict
		}
		m.Version++
		if err := tx.Save(&m).Error; err != nil {
			return err
		}
		return salesAudit(tx, actor, "user:"+m.UserID, m)
	})
	return m, err
}

func deleteGroup(tx *gorm.DB, actor string, g sales.Group) error {
	if g.ID == "" || g.ID == "default" {
		return ErrInvalid
	}
	var n int64
	if err := tx.Model(&sales.Member{}).Where("group_id=?", g.ID).Count(&n).Error; err != nil {
		return err
	}
	if n != 0 {
		return ErrConflict
	}
	q := tx.Where("id=? AND version=?", g.ID, g.Version).Delete(&sales.Group{})
	if q.Error != nil {
		return q.Error
	}
	if q.RowsAffected != 1 {
		return ErrConflict
	}
	return salesAudit(tx, actor, "group:"+g.ID, nil)
}

func (s *Service) SavePlatformSales(ctx context.Context, actor string, p sales.Platform) (sales.Platform, error) {
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := salesWrite(tx, actor); err != nil {
			return err
		}
		if p.Version < 1 || p.MultiplierBPS < 1 || p.MultiplierBPS > 1000000 ||
			p.Models == nil || len(p.Models) > 2000 {
			return ErrInvalid
		}
		ids := make([]string, 0, len(p.Models))
		for id, v := range p.Models {
			if !validID(id) || v < 1 || v > 1000000 {
				return ErrInvalid
			}
			ids = append(ids, id)
		}
		if len(ids) > 0 {
			var n int64
			if err := tx.Table("published_models").Where("id IN ?", ids).Count(&n).Error; err != nil {
				return err
			}
			if n != int64(len(ids)) {
				return ErrInvalid
			}
		}
		p.Version++
		res := tx.Model(&sales.Platform{}).Where("singleton AND version=?", p.Version-1).Select("*").Updates(&p)
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected != 1 {
			return ErrConflict
		}
		return salesAudit(tx, actor, "platform", p)
	})
	return p, err
}
