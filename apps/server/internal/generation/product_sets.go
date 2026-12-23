package generation

import (
	"encoding/json"
	"fmt"
	"strings"
)

type ProductSetSelection struct {
	ShotTypes        []string `json:"shotTypes,omitempty"`
	Tool             string   `json:"tool,omitempty"`
	Modules          []string `json:"modules,omitempty"`
	Layout           string   `json:"layout,omitempty"`
	Replication      string   `json:"replication,omitempty"`
	ReferenceAssetID string   `json:"referenceAssetId,omitempty"`
	Optimizations    []string `json:"optimizations,omitempty"`
	TargetColor      string   `json:"targetColor,omitempty"`
	Region           string   `json:"region,omitempty"`
	Platform         string   `json:"platform"`
	Language         string   `json:"language"`
	Mode             string   `json:"mode"`
	White            int      `json:"white"`
	Scene            int      `json:"scene"`
	Selling          int      `json:"selling"`
	Detail           int      `json:"detail"`
}

type ProductSetSnapshot struct {
	ProductSetSelection
	ConfigurationVersion *int64 `json:"configurationVersion,omitempty"`
	BatchID              string `json:"batchId"`
	Shot                 string `json:"shot"`
	Index                int    `json:"index"`
	Total                int    `json:"total"`
	Revision             string `json:"revision"`
}

type ProductSetPlanInput struct {
	ProductSet ProductSetSelection `json:"productSet"`
	Prompt     string              `json:"prompt"`
}

type ProductSetShot struct {
	Kind   string `json:"kind"`
	Name   string `json:"name"`
	Prompt string `json:"prompt"`
}

type ProductSetPlan struct {
	Selection ProductSetSelection `json:"selection"`
	Shots     []ProductSetShot    `json:"shots"`
	Revision  string              `json:"revision"`
}

const productSetRevision = "product-set-v1"

const productSetPrompt = `为%s制作电商商品套图。仅以用户参考图和商品资料为事实来源，
严格保留商品的形状、颜色、材质、品牌标识及包装；多张参考图视为同一商品的不同视角。
整组统一色调、光线和摄影风格。
商品资料与要求：%s
当前画面：%s，第%d张，共%d张同类图片，使用不同构图但保持商品身份一致。%s
文字语言：%s。只允许出现用户明确提供的真实文案；无依据时省略文字。
不得声称已满足平台合规要求，不添加水印。`

var productPlatforms = map[string]string{
	"amazon": "亚马逊", "taobao": "淘宝天猫", "1688": "1688", "temu": "Temu", "tiktok": "TikTok Shop",
	"pdd": "拼多多", "douyin": "抖音电商", "ozon": "OZON", "independent": "独立站", "shopee": "Shopee",
	"alibaba": "阿里国际站", "aliexpress": "速卖通", "shein": "SHEIN", "jd": "京东", "mercado": "美客多",
	"coupang": "Coupang", "wayfair": "Wayfair", "lazada": "Lazada", "ebay": "eBay",
}
var productLanguages = map[string]string{
	"en": "英文", "zh": "简体中文", "ja": "日文", "ko": "韩文", "de": "德文", "fr": "法文",
	"es": "西班牙文", "pt": "葡萄牙文", "ru": "俄文", "ar": "阿拉伯文", "none": "不添加文字",
}

func toolBatchLimit(input ImageToolInput) int {
	if input.Creation != nil &&
		(input.Creation.TemplateID == "image-resize" || input.Creation.TemplateID == "image-translate") {
		return 8
	}
	if input.ProductSet != nil {
		return 12
	}
	return 4
}

// PlanProductSet is deterministic and makes no provider requests. It never invents product facts.
func PlanProductSet(input ProductSetPlanInput) (ProductSetPlan, error) {
	c := input.ProductSet
	if c.Tool != "" && c.Tool != "product-set" {
		return planProductTool(input)
	}
	if c.Mode == "types" {
		return planSelectedShotTypes(input)
	}
	if !emptyProductToolOptions(c) {
		return ProductSetPlan{}, ErrInvalid
	}
	if productPlatforms[c.Platform] == "" || productLanguages[c.Language] == "" ||
		(c.Mode != "smart" && c.Mode != "custom") || len([]rune(input.Prompt)) > 3000 {
		return ProductSetPlan{}, ErrInvalid
	}
	if c.Mode == "smart" {
		c.White, c.Scene, c.Selling, c.Detail = 1, 2, 2, 2
	}
	if c.White < 1 || c.White > 6 || c.Scene < 0 || c.Scene > 6 || c.Selling < 0 || c.Selling > 6 ||
		c.Detail < 0 || c.Detail > 6 || c.White+c.Scene+c.Selling+c.Detail > 12 {
		return ProductSetPlan{}, ErrInvalid
	}
	plan := ProductSetPlan{Selection: c, Revision: productSetRevision, Shots: []ProductSetShot{}}
	kinds := []struct {
		kind, name, direction string
		count                 int
	}{
		{"white", "白底图", "纯白背景商品主图，完整展示商品，真实接触阴影，不添加道具、文案、边框或水印。", c.White},
		{"scene", "场景图", "符合商品真实用途的生活场景，商品为视觉主体，自然光照与真实尺度，不改变商品结构。", c.Scene},
		{"selling", "卖点图", "围绕用户已提供的一个真实卖点进行视觉表达；没有依据时用商品可见外观展示，不虚构功效、认证或对比结论。", c.Selling},
		{"detail", "细节图", "通过不同角度和景别展示参考图中可见的材质和工艺；不可见部分不臆造，不添加未经提供的尺寸、重量或规格。", c.Detail},
	}
	for _, kind := range kinds {
		for i := 0; i < kind.count; i++ {
			prompt := fmt.Sprintf(productSetPrompt, productPlatforms[c.Platform], strings.TrimSpace(input.Prompt),
				kind.name, i+1, kind.count, kind.direction, productLanguages[c.Language])
			if c.Language == "none" {
				prompt += "禁止任何新增文字、数字、标签或排版文案。"
			}
			plan.Shots = append(plan.Shots, ProductSetShot{Kind: kind.kind, Name: kind.name, Prompt: prompt})
		}
	}
	return plan, nil
}

func productSetInputs(input ImageToolInput, prefix string) ([]Input, error) {
	if input.ProductSet == nil {
		in, err := toolStyleInput(input, prefix)
		if err != nil {
			return nil, err
		}
		inputs := make([]Input, input.Count)
		for i := range inputs {
			inputs[i] = in
		}
		return inputs, nil
	}
	if input.Style != nil || len(input.InputAssetIDs) < 1 || len(input.InputAssetIDs) > 4 {
		return nil, ErrInvalid
	}
	if err := validateProductReferences(*input.ProductSet, input.InputAssetIDs); err != nil {
		return nil, err
	}
	plan, err := PlanProductSet(ProductSetPlanInput{ProductSet: *input.ProductSet, Prompt: input.Prompt})
	if err != nil || input.Count != len(plan.Shots) {
		return nil, ErrInvalid
	}
	inputs := make([]Input, 0, len(plan.Shots))
	for i, shot := range plan.Shots {
		snapshot := ProductSetSnapshot{ProductSetSelection: plan.Selection, BatchID: input.RequestID, Shot: shot.Kind,
			Index: i + 1, Total: len(plan.Shots), Revision: plan.Revision,
			ConfigurationVersion: input.ProductToolVersion}
		raw, err := json.Marshal(snapshot)
		if err != nil {
			return nil, err
		}
		inputs = append(inputs, Input{toolImage: true, toolProductJSON: string(raw),
			toolUserPrompt: strings.TrimSpace(input.Prompt),
			ScopeID:        input.ScopeID, ModelID: input.ModelID, TemplateRevision: input.TemplateRevision,
			Prompt:        strings.TrimSpace(prefix + "\n" + shot.Prompt),
			Parameters:    input.Parameters,
			InputAssetIDs: input.InputAssetIDs})
	}
	return inputs, nil
}
