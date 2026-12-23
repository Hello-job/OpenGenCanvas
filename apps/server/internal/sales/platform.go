package sales

import "gorm.io/gorm"

type Platform struct {
	Version       int64            `json:"version"`
	MultiplierBPS int64            `json:"multiplierBps" gorm:"column:multiplier_bps"`
	Models        map[string]int64 `json:"models" gorm:"serializer:json"`
}

func (Platform) TableName() string { return "sales_platform" }

func (g *Group) Rates(model string) Override {
	x := g.Models[model]
	if x.PointsPerCNY == "" {
		x.PointsPerCNY = g.PointsPerCNY
	}
	if x.PointsPerUSD == "" {
		x.PointsPerUSD = g.PointsPerUSD
	}
	return x
}

func (g *Group) LoadPlatform(tx *gorm.DB) error {
	return tx.Take(&g.Platform).Error
}
