package credits

import (
	"context"
	"strconv"
	"strings"
	"unicode/utf8"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storefront"
)

// PreviewPublishedDefinition reads the exact immutable versions selected by the admin simulator.
func PreviewPublishedDefinition(tx *gorm.DB, def models.PricingDefinition,
	route storefront.RouteSelection, in PricePreviewInput) (PricePreview, error) {
	if def.ID != route.ChannelModelID || def.Revision != route.ChannelRevision {
		return PricePreview{}, ErrConflict
	}
	frozen, err := FreezeSelectionTx(tx, route.PriceModelID, route.PriceRevision, route)
	if err != nil {
		return PricePreview{}, err
	}
	if frozen.Channel == nil || frozen.Price == nil {
		return PricePreview{}, ErrPricing
	}
	action := in.Action
	if action == "" {
		action = "generation"
		if def.Kind == "chat" {
			action = "inference"
		}
	}
	action = videoPricingAction(frozen.Price, action, in.ReferenceVideo || in.ReferenceDurationMS > 0)
	rule := selectPriceRule(*frozen.Price, in.Parameters, action)
	if rule == nil {
		return PricePreview{}, ErrPricing
	}
	in.Action = action
	frozen.Sales = in.sales
	setting := frozen.Valuation
	if rule.Settlement == GatewaySettlement {
		out, err := previewGateway(frozen, rule, in.quota)
		if err != nil {
			return out, err
		}
		return previewProcurement(out, frozen.Channel.Cost, in, setting.Policy)
	}
	out, err := simulatePrice(rule, def, in, setting.Policy)
	if err != nil {
		return PricePreview{}, err
	}
	if err = applyRetailPreview(frozen, rule, in, setting.Policy, &out); err != nil {
		return out, err
	}
	return previewProcurement(out, frozen.Channel.Cost, in, setting.Policy)
}

func previewReserve(f PriceSnapshot, r *Rule, in PricePreviewInput, out *PricePreview) error {
	if r.Unit != "token" && r.Program == nil || r.Reserve == "" {
		return nil
	}
	sample := QuoteInput{referenceMS: in.ReferenceDurationMS, Parameters: in.Parameters,
		Prompt: strings.TrimSpace(in.Prompt)}
	if err := f.freezeItemSales(r, sample, in.ReferenceImageCount); err != nil {
		return err
	}
	extra, _, err := itemTotals(r.Items, sample, in.ReferenceImageCount)
	if err != nil {
		return err
	}
	cap, err := amount(r.Reserve, false)
	if r.Program != nil {
		cap, err = expressionReserve(*r, freezeProgram(r.Program, sample, in.ReferenceImageCount))
	}
	if out.VideoTokens != nil {
		cap, err = pixelFrameReserve(r, out.VideoTokens, cap, err)
	}
	cap, err = addCharge(cap, extra, err)
	if err != nil {
		return err
	}
	cap, err = groupedWithExtras(f, r, cap, extra)
	if err != nil {
		return err
	}
	out.Reserve = strconv.FormatInt(cap, 10)
	if out.Amount != nil {
		n, e := amount(*out.Amount, false)
		if e != nil {
			return e
		}
		out.ExceedsReserve = n > cap
	}
	return nil
}

func previewGateway(frozen PriceSnapshot, r *Rule, quota *int64) (PricePreview, error) {
	out := PricePreview{Unit: r.Unit}
	if r.GatewayFixedRate != "" {
		v, err := groupedText(frozen, r, r.GatewayFixedRate)
		if err != nil {
			return out, err
		}
		out.Amount = &v
		return out, nil
	}
	cap, err := amount(r.Rate, false)
	if err != nil {
		return out, err
	}
	cap, err = groupedAmount(frozen, r, cap)
	if err != nil {
		return out, err
	}
	out.Reserve = strconv.FormatInt(cap, 10)
	if quota == nil {
		return out, nil
	}
	raw, err := gatewayValue(frozen, *quota)
	if err != nil {
		return out, err
	}
	n, err := roundedMinorUnits(raw)
	if err != nil {
		return out, err
	}
	n, err = groupedExact(frozen, r, n, raw)
	if err != nil {
		return out, err
	}
	value := strconv.FormatInt(n, 10)
	out.Amount = &value
	out.Estimated = true
	out.ExceedsReserve = n > cap
	return out, nil
}

func previewProcurement(out PricePreview, cost *ProcurementSnapshot, in PricePreviewInput,
	policy CostPolicy) (PricePreview, error) {
	out.SupplierEstimate, out.Margin = nil, nil
	sample := QuoteInput{referenceMS: in.ReferenceDurationMS, Parameters: in.Parameters,
		Prompt: strings.TrimSpace(in.Prompt)}
	channel := ChannelSnapshot{Cost: cost}
	if in.ReferenceVideo || in.ReferenceDurationMS > 0 || in.Action == videoReferenceAction {
		channel.ReferenceVideoMS = &in.ReferenceDurationMS
	}
	meter, err := channel.meter(in.Action, sample, in.ReferenceImageCount)
	if err != nil {
		return out, err
	}
	var usage TokenUsage
	if in.Usage != nil {
		usage = *in.Usage
	} else if out.ImageOutput != nil {
		var zero int64
		usage = TokenUsage{Input: &zero, Output: &out.ImageOutput.Tokens}
	} else if out.VideoTokens != nil {
		usage = outputOnlyUsage(out.VideoTokens.FormulaTokens)
	}
	out.SupplierEstimate = meter.estimate(usage)
	if out.Amount != nil {
		minor, e := strconv.ParseInt(*out.Amount, 10, 64)
		if e != nil {
			return out, ErrPricing
		}
		out.Margin = previewMargin(policy, minor, out.SupplierEstimate)
	}
	return out, nil
}

type ChannelPreview struct {
	ChannelModelID   string          `json:"channelModelId"`
	ChannelName      string          `json:"channelName"`
	UpstreamModel    string          `json:"upstreamModel"`
	SupplierEstimate *SupplierAmount `json:"supplierEstimate,omitempty"`
	Margin           *PriceMargin    `json:"margin,omitempty"`
}

func (s *Service) previewChannels(ctx context.Context, id string, in PricePreviewInput, out PricePreview,
	policy CostPolicy) (PricePreview, error) {
	out.SupplierEstimate, out.Margin = nil, nil
	intent := models.RouteIntent{Parameters: in.Parameters, Images: in.ReferenceImageCount,
		PromptLength: utf8.RuneCountInString(strings.TrimSpace(in.Prompt))}
	if in.ReferenceVideo || in.ReferenceDurationMS > 0 || in.Action == videoReferenceAction {
		intent.Videos = 1
	}
	tx := s.DB.WithContext(ctx)
	routes, err := s.Models.WithDB(tx).ProcurementCandidates(ctx, id, in.TemplateRevision, intent)
	if err != nil {
		return out, err
	}
	for _, r := range routes {
		cost, err := pinnedProcurement(tx, r)
		if err != nil {
			return out, err
		}
		trial, err := previewProcurement(out, cost, in, policy)
		if err != nil {
			return out, err
		}
		out.Channels = append(out.Channels, ChannelPreview{ChannelModelID: r.ChannelModelID, ChannelName: r.ChannelName,
			UpstreamModel: r.UpstreamModel, SupplierEstimate: trial.SupplierEstimate, Margin: trial.Margin})
	}
	return out, nil
}
