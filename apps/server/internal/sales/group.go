package sales

import (
	"context"
	"gorm.io/gorm"
	"slices"
)

type Group struct {
	Platform      Platform            `json:"-" gorm:"-"`
	ID            string              `json:"id"`
	Name          string              `json:"name"`
	Version       int64               `json:"version"`
	AllChannels   bool                `json:"allChannels"`
	Channels      []string            `json:"channels" gorm:"serializer:json"`
	MultiplierBPS int64               `json:"multiplierBps" gorm:"column:multiplier_bps"`
	Models        map[string]Override `json:"models" gorm:"serializer:json"`
	PointsPerCNY  string              `json:"pointsPerCny"`
	PointsPerUSD  string              `json:"pointsPerUsd"`
}
type Override struct {
	MultiplierBPS int64  `json:"multiplierBps"`
	PointsPerCNY  string `json:"pointsPerCny"`
	PointsPerUSD  string `json:"pointsPerUsd"`
}

func (Group) TableName() string { return "sales_groups" }

type Member struct {
	UserID  string `json:"userId" gorm:"primaryKey"`
	GroupID string `json:"groupId"`
	Version int64  `json:"version"`
}

func (Member) TableName() string { return "sales_members" }
func (g *Group) Allows(id string) bool {
	return g == nil || g.AllChannels || slices.Contains(g.Channels, id)
}

type actorKey struct{}
type previewKey struct{}

func Preview(ctx context.Context, g *Group) context.Context {
	return context.WithValue(ctx, previewKey{}, g)
}

func WithActor(ctx context.Context, id string) context.Context {
	return context.WithValue(ctx, actorKey{}, id)
}
func Current(ctx context.Context, db *gorm.DB) (*Group, error) {
	if g, ok := ctx.Value(previewKey{}).(*Group); ok {
		return g, nil
	}
	actor, _ := ctx.Value(actorKey{}).(string)
	if actor == "" {
		return nil, nil
	}
	return ForUser(db.WithContext(ctx), actor)
}
func ForUser(db *gorm.DB, id string) (*Group, error) {
	var g Group
	err := db.Where("id=COALESCE((SELECT group_id FROM sales_members WHERE user_id=?),'default')", id).Take(&g).Error
	if err == nil {
		err = g.LoadPlatform(db)
	}
	return &g, err
}

// Hold the membership and tariff stable through confirmation and admission.
func Lock(db *gorm.DB, write bool) error {
	if write {
		return db.Exec("SELECT pg_advisory_xact_lock(749082361)").Error
	}
	return db.Exec("SELECT pg_advisory_xact_lock_shared(749082361)").Error
}
