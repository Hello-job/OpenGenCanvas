package credits

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"slices"
	"strconv"
	"time"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/sales"
	"opengencanvas.local/server/internal/scope"
)

type EstimateInput struct {
	CanvasText           bool       `json:"canvasText,omitempty"`
	DraftID              string     `json:"draftId,omitempty"`
	RunLimit             string     `json:"runLimit,omitempty"`
	AgentFileIDs         []string   `json:"agentFileIds,omitempty"`
	AgentPromptLength    int        `json:"agentPromptLength,omitempty"`
	MediaRequestID       string     `json:"mediaRequestId,omitempty"`
	BatchIndex           int        `json:"batchIndex,omitempty"`
	AgentReasoningEffort string     `json:"agentReasoningEffort,omitempty"`
	AgentRequestID       string     `json:"agentRequestId,omitempty"`
	BindQuote            bool       `json:"bindQuote,omitempty"`
	AgentBudget          bool       `json:"agentBudget,omitempty"`
	Input                QuoteInput `json:"input"`
	ReferenceCount       *int       `json:"referenceCount"`
	InputVideoAssetIDs   []string   `json:"inputVideoAssetIds,omitempty"`
}

type Estimate struct {
	MinimumBalance    string              `json:"minimumBalance,omitempty"`
	BillingMode       string              `json:"billingMode,omitempty"`
	BudgetPreview     string              `json:"budgetPreview,omitempty"`
	BudgetCeiling     string              `json:"budgetCeiling,omitempty"`
	FirstCall         string              `json:"firstCall,omitempty"`
	Available         string              `json:"available,omitempty"`
	RunLimit          string              `json:"runLimit,omitempty"`
	Calls             int                 `json:"calls,omitempty"`
	QuoteID           string              `json:"quoteId,omitempty"`
	ExpiresAt         *time.Time          `json:"expiresAt,omitempty"`
	Reserve           string              `json:"reserve,omitempty"`
	ReserveOnly       bool                `json:"reserveOnly,omitempty"`
	Amount            string              `json:"amount"`
	ImageTierEstimate string              `json:"imageTierEstimate,omitempty"`
	ImageOutput       *ImageOutput        `json:"imageOutput,omitempty"`
	VideoTokens       *VideoTokenEstimate `json:"videoTokens,omitempty"`
	Estimated         bool                `json:"estimated,omitempty"`
}

type ImageOutput struct {
	Width  int64 `json:"width"`
	Height int64 `json:"height"`
	Tokens int64 `json:"tokens"`
}

// A complete media draft can request a short-lived quote without reserving funds.
func (s *Service) Estimate(ctx context.Context, actor string, in EstimateInput) (Estimate, error) {
	var out Estimate
	if in.DraftID != "" && (!validID(in.DraftID) || !in.BindQuote || in.AgentBudget) || !in.validMediaSeed() ||
		in.AgentPromptLength < 0 ||
		in.AgentPromptLength > 32768 ||
		(!in.AgentBudget && (in.CanvasText || in.RunLimit != "" ||
			in.AgentPromptLength != 0 || len(in.AgentFileIDs) != 0)) {
		return out, ErrInvalid
	}
	if in.AgentBudget {
		return s.agentBudgetEstimate(ctx, actor, in)
	}
	if !in.normalizeMedia() {
		return out, ErrInvalid
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return s.estimateMedia(ctx, tx, actor, in, &out)
	})
	return out, err
}

func (s *Service) estimateMedia(ctx context.Context, tx *gorm.DB, actor string, in EstimateInput, out *Estimate) error {
	q, err := s.loadQuotePrice(ctx, tx, actor, in.Input, len(in.InputVideoAssetIDs) > 0, in.routeSeed())
	if err != nil {
		return err
	}
	if in.Input.Prompt == "" && (q.media == nil ||
		(q.media.Model.Kind != "image" && q.media.Model.Kind != "video") ||
		q.action != "generation" && q.action != videoReferenceAction) {
		return ErrInvalid
	}
	referenceImages, err := q.referenceImages(tx, in.Input)
	if err != nil {
		return err
	}
	paysPerImage := q.rule.Program != nil && q.rule.Program.Uses("images") ||
		slices.ContainsFunc(q.rule.Items, func(i ChargeItem) bool { return i.Meter == refImages })
	if (q.rule.ReferenceImageRate != "" || len(in.Input.InputAssetIDs) > 0 || paysPerImage) &&
		*in.ReferenceCount != referenceImages {
		return ErrInvalid
	}
	referenceMS, err := s.estimateReferenceDuration(tx, q, in)
	if err != nil {
		return err
	}
	in.Input.referenceMS = referenceMS
	if err := priceEstimate(q, in, referenceMS, referenceImages, out); err != nil {
		return err
	}
	if out.Estimated && q.media != nil {
		if err := applyEstimatePlugin(tx, q, in, referenceImages, out); err != nil {
			return err
		}
	}
	return bindEstimate(tx, actor, in, q, referenceImages, out)
}

func bindEstimate(tx *gorm.DB, actor string, in EstimateInput, q quotePrice, referenceImages int,
	out *Estimate) error {
	if !in.BindQuote || in.Input.Prompt == "" || q.media == nil || in.Input.ProductTool != "" {
		return nil
	}
	q.draftKey = &in.DraftID
	var quote Quote
	var err error
	switch {
	case (q.rule.Program != nil || q.media.Model.Kind == "image" && q.rule.Unit == "token") && out.Reserve != "":
		cap, e := amount(out.Reserve, false)
		if e != nil {
			return e
		}
		quote, err = savePricedQuote(tx, actor, in.Input, q, cap, q.rule.Unit, 1)
		if out.ReserveOnly {
			out.Amount = out.Reserve
		}
	case q.media.Model.Kind == "image" && out.ReserveOnly &&
		q.rule.Settlement == GatewaySettlement && q.rule.Unit != "token":
		quote, err = saveQuote(tx, actor, in.Input, q, referenceImages)
		if err == nil {
			out.Amount = strconv.FormatInt(quote.Amount, 10)
			out.Reserve = out.Amount
		}
	case q.rule.Unit != "token" && !out.Estimated && !out.ReserveOnly:
		quote, err = saveQuote(tx, actor, in.Input, q, referenceImages)
	default:
		return nil
	}
	if err != nil {
		return err
	}
	out.QuoteID, out.ExpiresAt = quote.ID, &quote.ExpiresAt
	return nil
}

func addEstimateDocuments(tx *gorm.DB, actor string, ids []string, intent *models.RouteIntent) error {
	if len(ids) == 0 {
		return nil
	}
	if len(ids) > 32 {
		return ErrInvalid
	}
	unique := slices.Clone(ids)
	slices.Sort(unique)
	unique = slices.Compact(unique)
	for _, id := range unique {
		if !validID(id) {
			return ErrInvalid
		}
	}
	var sizes []int64
	if err := tx.Model(&assets.AgentFile{}).
		Where("user_id = ? AND id IN ?", actor, unique).
		Pluck(
			"byte_size",
			&sizes,
		).Error; err != nil {
		return err
	}
	if len(sizes) != len(unique) {
		return ErrInvalid
	}
	for _, size := range sizes {
		intent.AddDocument(size)
	}
	return nil
}

func (s *Service) agentBudgetEstimate(ctx context.Context, actor string, in EstimateInput) (Estimate, error) {
	var out Estimate
	input := in.Input
	if (in.CanvasText && len(in.AgentFileIDs) > 0) ||
		input.ScopeID != scope.PersonalID(actor) || !validID(input.ModelID) ||
		(in.AgentRequestID != "" && !validID(in.AgentRequestID)) ||
		in.ReferenceCount == nil || (*in.ReferenceCount < 0 || *in.ReferenceCount > 128) ||
		len(input.InputAssetIDs)+len(in.InputVideoAssetIDs)+len(input.InputVideoAssetIDs)+len(input.Parameters) != 0 ||
		input.Action != "" && input.Action != "inference" ||
		input.ProductTool != "" || input.ProductToolVersion != nil {
		return out, ErrInvalid
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return s.estimateAgentTx(ctx, tx, actor, in, &out)
	})
	return out, err
}

func (s *Service) estimateAgentTx(
	ctx context.Context, tx *gorm.DB, actor string, in EstimateInput, out *Estimate,
) error {
	input := in.Input
	if _, err := scope.Resolve(tx, actor, in.Input.ScopeID, scope.Write); err != nil {
		return err
	}
	ctx = sales.WithActor(ctx, actor)
	intent := models.RouteIntent{Seed: in.Input.ScopeID, RequestID: in.AgentRequestID,
		PromptLength: in.AgentPromptLength, ChatScope: "agent", Images: *in.ReferenceCount,
		ReasoningEffort: in.AgentReasoningEffort}
	if err := addEstimateDocuments(tx, actor, in.AgentFileIDs, &intent); err != nil {
		return err
	}
	settings, err := platform.Read(tx)
	if err != nil {
		return err
	}
	chat, err := s.Models.WithDB(tx).WithChatResources(settings.Policy.Resource).
		ResolveChatIntent(ctx, in.Input.ModelID, in.Input.TemplateRevision, intent)
	if err != nil {
		return err
	}
	frozen, err := FreezeSelectionTx(tx, in.Input.ModelID, in.Input.TemplateRevision, chat.Route)
	if err != nil {
		return err
	}
	if frozen.Status != "quoted" || frozen.Price == nil {
		return ErrPricing
	}
	rule := selectPriceRule(*frozen.Price, nil, "inference")
	if rule == nil {
		return ErrPricing
	}
	task := settings.Policy.Task
	if in.CanvasText {
		task.AgentModelCalls = 1
	}
	raw := in.RunLimit
	if raw == "" {
		raw, err = ReadRunLimitTx(tx, actor)
		if err != nil {
			return err
		}
	}
	limit, err := ParseRunLimit(raw)
	if err != nil {
		return err
	}
	budget := ExecutionInput{
		Kind:             "agent",
		ActorID:          actor,
		ScopeID:          input.ScopeID,
		ModelID:          input.ModelID,
		TemplateRevision: input.TemplateRevision,
		Route:            chat.Route,
		RunLimit:         raw,
		InputLimit:       int64(*chat.Config.ContextWindow),
		OutputLimit:      int64(chat.Config.OutputLimit(task.AgentOutputTokens)),
		BudgetCalls:      task.AgentModelCalls,
	}
	if err = freezeSales(tx, &frozen, actor, input.ModelID); err != nil {
		return err
	}
	first, err := firstCallCost(frozen, budget)
	if err != nil {
		return err
	}
	n, err := groupedBudget(frozen, budget, *rule)
	if err != nil {
		return err
	}
	var balance int64
	if err = tx.Model(&Account{}).Select("COALESCE(MAX(available),0)").
		Where("scope_id=? AND member_id=''", input.ScopeID).Scan(&balance).Error; err != nil {
		return err
	}
	held := effectiveBudget(n, limit)
	out.BillingMode = settings.Policy.CreditBillingMode
	out.BudgetPreview = budgetPreview(budget, frozen, held, out.BillingMode)
	out.RunLimit = raw
	out.Calls = budget.BudgetCalls
	out.BudgetCeiling = minorText(&n)
	out.FirstCall = minorText(&first)
	out.Available = minorText(&balance)
	out.Amount = minorText(&held)
	if !in.CanvasText && enforced(out.BillingMode) {
		minimum := callMinimum(first, rule)
		out.MinimumBalance = minorText(&minimum)
		out.Amount = "0"
	}
	return nil
}

func priceEstimate(q quotePrice, in EstimateInput, referenceMS int64, referenceImages int, out *Estimate) error {
	if err := baseEstimate(q, in, referenceMS, referenceImages, out); err != nil {
		return err
	}
	var err error
	out.Amount, err = groupedPreview(q.frozen, q.rule, out.Amount, in.Input, referenceImages, nil, out.ImageOutput)
	if err != nil {
		return err
	}
	if out.Reserve != "" {
		if e := q.frozen.freezeItemSales(q.rule, in.Input, referenceImages); e != nil {
			return e
		}
		extra, _, e := itemTotals(q.rule.Items, in.Input, referenceImages)
		if e != nil {
			return e
		}
		n, e := amount(out.Reserve, false)
		if e != nil {
			return e
		}
		n, e = groupedWithExtras(q.frozen, q.rule, n, extra)
		if e != nil {
			return e
		}
		out.Reserve = strconv.FormatInt(n, 10)
	}
	return err
}
func (q quotePrice) projectedUsage(params map[string]any, refs int) usageProjection {
	m := q.media
	if m == nil || m.Protocol == nil || !m.Protocol.OpenAIImage {
		return nil
	}
	return projectUsage(m.UpstreamModel, m.Model, q.rule, params, refs)
}

func baseEstimate(q quotePrice, in EstimateInput, referenceMS int64, referenceImages int, out *Estimate) error {
	var amount int64
	var err error
	if q.rule.Program != nil && q.rule.Program.Metered() {
		project := q.projectedUsage(in.Input.Parameters, referenceImages)
		return expressionEstimate(*q.rule, in.Input, referenceImages, project, out)
	}
	if q.rule.Unit == "token" && q.media != nil && enforced(q.mode) {
		if q.rule.Reserve == "" {
			return ErrPricing
		}
		out.Reserve = q.rule.Reserve
	}
	switch {
	case q.rule.Settlement == GatewaySettlement && q.rule.GatewayFixedRate == "":
		cap, _, _, err := standardPriceAmount(q.rule, in.Input, referenceImages)
		if err != nil {
			return err
		}
		out.Amount = strconv.FormatInt(cap, 10)
		out.Reserve, out.ReserveOnly = out.Amount, true
		return nil
	case q.rule.Settlement == APIMartBilledUSD && q.media != nil && q.media.Model.Kind == "image":
		amount, _, err = gptImageEstimate(
			q.media.UpstreamModel, q.rule, in.Input.Parameters, in.Input.Prompt, referenceImages)
		out.Estimated = true
	case isSeedanceFormula(q.rule) && q.media != nil:
		if err := preparePixelFrameEstimate(q, in.Input.Parameters, referenceMS, out); err != nil {
			return err
		}
		amount, err = pixelFrameSale(q.rule, out.VideoTokens, false)
		out.Estimated = true
	case q.rule.Estimate != nil:
		amount, err = videoEstimateAmount(q.rule.Estimate, in.Input.Parameters, referenceMS)
		out.Estimated = true
	case q.rule.Unit == "token":
		out.ImageOutput, err = estimateMeteredOutput(q, in)
		if err == nil {
			amount, err = imageOutputAmount(q.rule, out.ImageOutput)
		}
	default:
		amount, _, _, err = standardPriceAmount(q.rule, in.Input, referenceImages)
	}
	if q.rule.Unit == "token" && len(q.rule.Items) > 0 {
		extra, itemErr := tokenEstimateExtras(q.rule.Items, in.Input, referenceImages, out)
		if itemErr != nil {
			return itemErr
		}
		amount, err = addCharge(amount, extra, err)
	}
	if err == ErrMetered && out.Reserve != "" {
		out.Amount, out.ReserveOnly = out.Reserve, true
		return nil
	}
	if err != nil {
		return err
	}
	out.Amount = strconv.FormatInt(amount, 10)
	return nil
}

func tokenEstimateExtras(items []ChargeItem, sample QuoteInput, referenceImages int, out *Estimate) (int64, error) {
	extra, _, err := itemTotals(items, sample, referenceImages)
	if err != nil || out.Reserve == "" {
		return extra, err
	}
	n, err := strconv.ParseInt(out.Reserve, 10, 64)
	n, err = addCharge(n, extra, err)
	if err != nil {
		return 0, err
	}
	out.Reserve = strconv.FormatInt(n, 10)
	return extra, nil
}

func preparePixelFrameEstimate(q quotePrice, parameters map[string]any, referenceMS int64, out *Estimate) error {
	var err error
	out.VideoTokens, err = videoPixelEstimate(q.media.UpstreamModel, parameters, referenceMS)
	if err != nil || out.Reserve == "" {
		return err
	}
	maximum, err := strconv.ParseInt(out.Reserve, 10, 64)
	reserve, err := pixelFrameReserve(q.rule, out.VideoTokens, maximum, err)
	if err != nil {
		return err
	}
	out.Reserve = strconv.FormatInt(reserve, 10)
	return nil
}

func (s *Service) estimateReferenceDuration(tx *gorm.DB, q quotePrice, in EstimateInput) (int64, error) {
	if len(in.InputVideoAssetIDs) == 0 {
		if in.Input.Action == videoReferenceAction {
			return 0, ErrInvalid
		}
		return 0, nil
	}
	if q.media == nil || q.media.Model.Kind != "video" ||
		q.media.ValidateInput(in.Input.Prompt, *in.ReferenceCount, len(in.InputVideoAssetIDs)) != nil {
		return 0, ErrInvalid
	}
	needsDuration := q.rule.needsReferenceSeconds() || isSeedanceFormula(q.rule)
	readDuration := needsDuration || q.rule.Estimate != nil && q.rule.Estimate.Formula == outputWithReference
	ms, err := s.referenceVideoDuration(tx, in.Input.ScopeID, in.InputVideoAssetIDs, readDuration)
	if err == nil && ms == 0 && needsDuration {
		return 0, ErrMetered
	}
	return ms, err
}

func estimateMeteredOutput(q quotePrice, in EstimateInput) (*ImageOutput, error) {
	m := q.media
	if m == nil || m.Model.Kind != "image" || q.action != "generation" || *in.ReferenceCount != 0 ||
		!models.UsesAPIMartBilling(m.Runtime.Provider, m.Runtime.BaseURL) {
		return nil, ErrMetered
	}
	output := maiImageOutput(m.UpstreamModel, in.Input.Parameters)
	if output == nil {
		return nil, ErrMetered
	}
	return output, nil
}

// MAI Image 2.6 and Flash use the fixed dimensions in the APIMart adapter's
// documented text-to-image table. Ratios in OpenGenCanvas's templates are a subset.
// https://docs.apimart.ai/en/api-reference/images/mai-image-2.6/generation
func maiImageOutput(upstream string, parameters map[string]any) *ImageOutput {
	if upstream != "mai-image-2.6" && upstream != "mai-image-2.6-flash" {
		return nil
	}
	resolution, _ := parameters["resolution"].(string)
	if resolution != "1K" && resolution != "2K" {
		return nil
	}
	var width, height int64
	switch parameters["ratio"] {
	case "16:9":
		width, height = 1344, 768
		if resolution == "2K" {
			width, height = 2048, 1152
		}
	case "1:4":
		width, height = 768, 3072
	case "4:1":
		width, height = 3072, 768
	default:
		return nil
	}
	return &ImageOutput{Width: width, Height: height, Tokens: width * height / 1024}
}

func imageOutputAmount(rule *Rule, output *ImageOutput) (int64, error) {
	if rule.Tokens == nil {
		return 0, ErrPricing
	}
	var zero int64
	return tokenSaleAmount(*rule.Tokens, rule.Sale, TokenUsage{Input: &zero, Output: &output.Tokens})
}

// MediaRequestID preserves the original slot even when only some outputs are regenerated.
func MediaRequestID(request string, index int) string {
	if index == 0 {
		return request
	}
	sum := sha256.Sum256([]byte(fmt.Sprintf("image-generator:%s:%d", request, index)))
	b := sum[:16]
	b[6], b[8] = b[6]&15|64, b[8]&63|128
	v := hex.EncodeToString(b)
	return v[:8] + "-" + v[8:12] + "-" + v[12:16] + "-" + v[16:20] + "-" + v[20:]
}

func (in EstimateInput) routeSeed() string {
	if in.MediaRequestID != "" {
		return MediaRequestID(in.MediaRequestID, in.BatchIndex)
	}
	if in.BindQuote {
		return newID()
	}
	return digest(in.Input)
}

func (in EstimateInput) validMediaSeed() bool {
	if in.MediaRequestID == "" {
		return in.BatchIndex == 0
	}
	return in.BatchIndex >= 0 && in.BatchIndex < 12 && validID(in.MediaRequestID) && !in.AgentBudget && !in.BindQuote
}

func (in *EstimateInput) normalizeMedia() bool {
	if len(in.Input.InputVideoAssetIDs) > 0 {
		if len(in.InputVideoAssetIDs) > 0 && !slices.Equal(in.InputVideoAssetIDs, in.Input.InputVideoAssetIDs) {
			return false
		}
		in.InputVideoAssetIDs = in.Input.InputVideoAssetIDs
	}
	in.Input.InputVideoAssetIDs = in.InputVideoAssetIDs
	if !normalizeQuoteInput(&in.Input) || in.ReferenceCount == nil || *in.ReferenceCount < 0 {
		return false
	}
	return true
}
