package credits

import (
	"context"
	"math/big"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/models"
)

type PriceSample struct {
	TemplateRevision string         `json:"templateRevision"`
	Parameters       map[string]any `json:"parameters"`
	ReferenceVideo   bool           `json:"referenceVideo,omitempty"`
}

type PricePreviewInput struct {
	sales *SalesTerms
	quota *int64
	PriceSample
	Rules               []Rule      `json:"rules"`
	Action              string      `json:"action"`
	Prompt              string      `json:"prompt"`
	Usage               *TokenUsage `json:"usage,omitempty"`
	ReferenceDurationMS int64       `json:"referenceDurationMs,omitempty"`
	ReferenceImageCount int         `json:"referenceImageCount,omitempty"`
}

type PriceMargin struct {
	cost, profit *big.Rat
	RevenueCNY   string `json:"revenueCny"`
	ProfitCNY    string `json:"profitCny"`
	Percent      string `json:"percent,omitempty"`
}

type PricePreview struct {
	Reserve          string              `json:"reserve,omitempty"`
	ExceedsReserve   bool                `json:"exceedsReserve,omitempty"`
	Channels         []ChannelPreview    `json:"channels,omitempty"`
	Margin           *PriceMargin        `json:"margin,omitempty"`
	SupplierEstimate *SupplierAmount     `json:"supplierEstimate,omitempty"`
	Unit             string              `json:"unit"`
	Amount           *string             `json:"amount"`
	ImageOutput      *ImageOutput        `json:"imageOutput,omitempty"`
	VideoTokens      *VideoTokenEstimate `json:"videoTokens,omitempty"`
	Estimated        bool                `json:"estimated,omitempty"`
}

func (s *Service) previewDefinition(
	ctx context.Context, actor, id string, in PriceSample,
) (models.PricingDefinition, error) {
	var def models.PricingDefinition
	if !validID(id) {
		return def, ErrInvalid
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := admin(tx, actor); err != nil {
			return err
		}
		m, err := definition(tx, s.Models, id)
		if err != nil {
			return err
		}
		if m.Revision != in.TemplateRevision {
			return ErrConflict
		}
		if len(m.Fields) != len(in.Parameters) || !m.AllowsCombination(in.Parameters) {
			return ErrInvalid
		}
		for _, field := range m.Fields {
			if !gateway.ValidField(field, in.Parameters[field.Key]) {
				return ErrInvalid
			}
		}
		def = m.ForParameters(in.Parameters)
		return nil
	})
	return def, err
}

// Preview simulates draft prices without publishing or creating quotes or wallet events.
func (s *Service) Preview(ctx context.Context, actor, id string, in PricePreviewInput) (PricePreview, error) {
	m, err := s.previewDefinition(ctx, actor, id, in.PriceSample)
	if err != nil {
		return PricePreview{}, err
	}
	if !slices.Contains(gateway.BillableActions(m.PublicModel), in.Action) ||
		utf8.RuneCountInString(in.Prompt) > 10000 || in.ReferenceImageCount < 0 ||
		in.ReferenceImageCount > m.MaxImages ||
		in.ReferenceDurationMS < 0 || in.ReferenceDurationMS > 10000000 {
		return PricePreview{}, ErrInvalid
	}
	if err := compileGlobalRules(s.DB.WithContext(ctx), in.Rules); err != nil {
		return PricePreview{}, err
	}
	if err := validateModelPrices(m, in.Rules); err != nil {
		return PricePreview{}, err
	}
	rule := selectPriceRule(Price{Rules: in.Rules}, in.Parameters, in.Action)
	if rule == nil {
		return PricePreview{}, ErrPricing
	}
	if (in.ReferenceVideo || rule.Action == videoReferenceAction) &&
		(rule.needsReferenceSeconds() || isSeedanceFormula(rule)) && in.ReferenceDurationMS == 0 {
		return PricePreview{Unit: rule.Unit}, nil
	}
	setting, err := readGlobalPolicy(s.DB.WithContext(ctx), "SHARE")
	if err != nil {
		return PricePreview{}, err
	}
	if rule.GlobalVersion != 0 && rule.GlobalVersion != setting.Version {
		return PricePreview{}, ErrConflict
	}
	out, err := simulatePrice(rule, m, in, setting.Policy)
	if err != nil {
		return out, err
	}
	if err = applyRetailPreview(PriceSnapshot{}, rule, in, setting.Policy, &out); err != nil {
		return out, err
	}
	if m.Provider == "logical" {
		return s.previewChannels(ctx, id, in, out, setting.Policy)
	}
	p, err := gateway.CurrentProcurement(s.DB.WithContext(ctx), id)
	if err != nil {
		return PricePreview{}, err
	}
	if p.ID == "" {
		// A retail calculation basis is not evidence of a purchase tariff.
		out.SupplierEstimate, out.Margin = nil, nil
		return out, nil
	}
	return previewProcurement(out, freezeProcurement(p, m.Revision), in, setting.Policy)
}

func simulatePrice(
	rule *Rule, m models.PricingDefinition, in PricePreviewInput, policy CostPolicy,
) (PricePreview, error) {
	sample := QuoteInput{referenceMS: in.ReferenceDurationMS, Parameters: in.Parameters,
		Prompt: strings.TrimSpace(in.Prompt)}
	if rule.Program != nil && rule.Program.Metered() {
		return previewExpression(rule, m, in, sample)
	}
	return previewStandard(rule, m, in, policy, sample)
}

func previewStandard(rule *Rule, m models.PricingDefinition, in PricePreviewInput, policy CostPolicy,
	sample QuoteInput) (PricePreview, error) {
	usage := TokenUsage{}
	if in.Usage != nil {
		usage = *in.Usage
	}
	extra, costItems, err := itemTotals(rule.Items, sample, in.ReferenceImageCount)
	if err != nil {
		return PricePreview{}, err
	}
	meter := supplierMeter(*rule, sample, in.ReferenceImageCount, costItems)
	out := PricePreview{Unit: rule.Unit, SupplierEstimate: meter.estimate(usage)}
	var cost int64
	if rule.Unit == "token" {
		switch {
		case rule.Settlement == APIMartBilledUSD && m.Kind == "image":
			cost, out.SupplierEstimate, err = gptImageEstimate(
				m.UpstreamModel, rule, in.Parameters, in.Prompt, in.ReferenceImageCount)
			out.Estimated = true
		case in.Usage != nil:
			out.Estimated = rule.Settlement == APIMartBilledUSD
			if isSeedanceFormula(rule) && in.Usage.Output != nil {
				u := outputOnlyUsage(*in.Usage.Output)
				in.Usage = &u
			}
			cost, err = settlementAmount(*rule.Tokens, rule.Sale, rule.Settlement, *in.Usage)
		case isSeedanceFormula(rule):
			upstream := m.ForParameters(in.Parameters).UpstreamModel
			out.VideoTokens, err = videoPixelEstimate(upstream, in.Parameters, in.ReferenceDurationMS)
			if err != nil {
				return out, err
			}
			cost, err = pixelFrameSale(rule, out.VideoTokens, false)
			out.SupplierEstimate = meter.estimate(outputOnlyUsage(out.VideoTokens.FormulaTokens))
			out.Estimated = true
		case rule.Estimate != nil:
			cost, err = videoEstimateAmount(rule.Estimate, in.Parameters, in.ReferenceDurationMS)
			if err == ErrMetered {
				return out, nil
			}
			out.Estimated = true
			if rule.Estimate.Cost != nil {
				out.SupplierEstimate = estimateVideoSupplier(*rule.Estimate, sample, costItems)
			}
		case m.Kind == "image" && m.AccountPricing && in.Action == "generation" && in.ReferenceImageCount == 0:
			out.ImageOutput = maiImageOutput(m.UpstreamModel, in.Parameters)
			if out.ImageOutput == nil {
				return out, nil
			}
			cost, err = imageOutputAmount(rule, out.ImageOutput)
			var zero int64
			out.SupplierEstimate = meter.estimate(TokenUsage{Input: &zero, Output: &out.ImageOutput.Tokens})
		default:
			return out, nil
		}
		cost, err = addCharge(cost, extra, err)
	} else {
		cost, _, _, err = standardPriceAmount(rule, sample, in.ReferenceImageCount)
	}
	if err != nil {
		return out, err
	}
	out.Margin = previewMargin(policy, cost, out.SupplierEstimate)
	value := strconv.FormatInt(cost, 10)
	out.Amount = &value
	return out, nil
}

// SupplierQuote uses the configured connection and model. Clients cannot choose
// an endpoint, model override, or credentials through the billing interface.
func (s *Service) SupplierQuote(ctx context.Context, actor, id string, in PriceSample) (apimart.AccountQuote, error) {
	m, err := s.previewDefinition(ctx, actor, id, in)
	if err != nil {
		return apimart.AccountQuote{}, err
	}
	if !m.AccountPricing || s.APIMart == nil {
		return apimart.AccountQuote{}, ErrSupplierUnavailable
	}
	conn, err := s.Models.RuntimeConnection(ctx, m.ConnectionID)
	if err != nil {
		return apimart.AccountQuote{}, err
	}
	call, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	spec := gateway.APIMartSpec(m.UpstreamModel, in.Parameters)
	hasInputTier := m.UpstreamModel == "seedance-2.5" || m.UpstreamModel == "seedance-2-5-flash"
	if in.ReferenceVideo && hasInputTier && spec.Get("resolution") != "" {
		spec.Set("resolution", spec.Get("resolution")+"-input")
	}
	prices, err := s.APIMart.QuoteAccount(call, conn, spec)
	if err != nil {
		return apimart.AccountQuote{}, ErrSupplierUnavailable
	}
	return prices, nil
}

func previewExpression(
	rule *Rule, m models.PricingDefinition, in PricePreviewInput, sample QuoteInput,
) (PricePreview, error) {
	out := PricePreview{Unit: rule.Unit}
	if in.Usage == nil {
		var project usageProjection
		if m.OpenAIImage {
			project = projectUsage(m.UpstreamModel, m.PublicModel, rule, in.Parameters, in.ReferenceImageCount)
		}
		var estimate Estimate
		if err := expressionEstimate(*rule, sample, in.ReferenceImageCount, project, &estimate); err != nil {
			return out, err
		}
		if estimate.Estimated {
			out.Estimated, out.Amount = true, &estimate.Amount
		}
		return out, nil
	}
	cost, err := expressionAmount(freezeProgram(rule.Program, sample, in.ReferenceImageCount).Final(in.Usage.facts()))
	if err != nil {
		return out, err
	}
	value := strconv.FormatInt(cost, 10)
	out.Amount = &value
	return out, nil
}
