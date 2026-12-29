package credits

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"unicode/utf8"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/sales"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

type RouteSample struct {
	VideoReverse bool `json:"videoReverse,omitempty"`
	models.RouteIntent
	GroupID             string      `json:"groupId,omitempty"`
	Quota               *int64      `json:"quota,omitempty"`
	Prompt              string      `json:"prompt"`
	ReferenceDurationMS int64       `json:"referenceDurationMs"`
	Usage               *TokenUsage `json:"usage,omitempty"`
	Version             int64       `json:"version,omitempty"`
}

type SimulatedRoute struct {
	VideoMode string `json:"videoMode,omitempty"`
	storefront.RouteDecision
	Preview      *PricePreview `json:"preview,omitempty"`
	PreviewError string        `json:"previewError,omitempty"`
}

// Admin-only. Resolve routes, sale rates, conversion and acquisition costs
// from one snapshot. No supplier calls, quotes, reservations or attempts.
func SimulateRoutes(ctx context.Context, s *storefront.Service, id string, in RouteSample) ([]SimulatedRoute, error) {
	if in.VideoReverse {
		in.ChatScope, in.NativeVideo, in.Images, in.Videos, in.ReferenceDurationMS = "", false, 0, 0, 0
		in.VideoReverseFrames = -1
		if storage.VideoSamplingAvailable() {
			in.VideoReverseFrames = canvas.ScriptVideoFrames
		}
	}
	in.PromptLength = utf8.RuneCountInString(strings.TrimSpace(in.Prompt))
	if (in.Quota != nil && (*in.Quota < 0 || *in.Quota > MaxAmount)) || in.PromptLength > 10000 ||
		in.ReferenceDurationMS < 0 || in.ReferenceDurationMS > 10000000 ||
		(in.ReferenceDurationMS > 0 && in.Videos == 0) || in.Version < 0 {
		return nil, models.ErrInvalid
	}
	out := []SimulatedRoute{}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		ctx, st, err := simulationGroup(ctx, tx, in.GroupID)
		if err != nil {
			return err
		}
		rows, err := s.WithDB(tx).SimulateVersion(ctx, id, in.RouteIntent, in.Version)
		if err != nil {
			return err
		}
		for _, row := range rows {
			result, err := simulateCandidate(tx, in, row, st)
			if err != nil {
				return err
			}
			out = append(out, result)
		}
		return nil
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	return out, err
}

func simulationGroup(ctx context.Context, tx *gorm.DB, group string) (context.Context, *sales.Group, error) {
	if group == "" {
		return ctx, nil, nil
	}
	var g sales.Group
	err := tx.Where("id=?", group).Take(&g).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return ctx, nil, models.ErrInvalid
	}
	if err != nil {
		return ctx, nil, err
	}
	if err := g.LoadPlatform(tx); err != nil {
		return ctx, nil, err
	}
	return sales.Preview(ctx, &g), &g, nil
}

func simulateCandidate(tx *gorm.DB, in RouteSample, row storefront.RouteDecision,
	st *sales.Group) (SimulatedRoute, error) {
	result := SimulatedRoute{RouteDecision: row}
	if row.Eligible {
		if in.VideoReverse {
			result.VideoMode = "frames"
			if row.Definition.MaxVideos > 0 {
				result.VideoMode = "native"
			}
		}
		var selected *SalesTerms
		if st != nil {
			selected = terms(st, row.Route.PriceModelID)
		}
		preview, err := PreviewPublishedDefinition(tx, row.Definition, row.Route, PricePreviewInput{
			sales: selected, quota: in.Quota,
			PriceSample: PriceSample{TemplateRevision: row.Route.PriceRevision, Parameters: in.Parameters,
				ReferenceVideo: in.Videos > 0},
			Action: row.PricingAction, Prompt: in.Prompt, ReferenceDurationMS: in.ReferenceDurationMS,
			ReferenceImageCount: in.Images, Usage: in.Usage,
		})
		switch {
		case err == nil:
			result.Preview = &preview
		case errors.Is(err, ErrPricing), errors.Is(err, ErrInvalid), errors.Is(err, ErrMetered):
			result.PreviewError = "无法试算，请核对计量参数和价格"
		default:
			return result, err
		}
	}
	return result, nil
}
