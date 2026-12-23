package generation

import (
	"fmt"
	"regexp"
	"strings"
)

var productColor = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

var detailModules = map[string]string{
	"hero": "首屏主视觉", "core": "核心卖点图", "usageScene": "使用场景图", "multiAngle": "多角度图",
	"brandStory": "品牌故事图", "comparison": "效果对比图", "process": "工艺制作图", "size": "尺寸尺码图",
	"specs": "规格/参数表", "accessories": "配件/赠品图", "series": "系列展示图", "ingredients": "商品成分图",
	"afterSales": "售后保障图", "usageAdvice": "使用建议图",
}
var detailDirections = map[string]string{
	"hero":        "以完整商品为主体，建立整页视觉基调；仅使用已确认的核心信息。",
	"core":        "围绕一项已提供的商品卖点进行视觉表达，无依据时只展示外观。",
	"usageScene":  "呈现已知真实用途与环境；没有用途依据时用中性静物场景。",
	"multiAngle":  "仅采用参考支持的可见角度，不臆造背面或内部结构。",
	"brandStory":  "只呈现用户提供的真实品牌故事，不编造历史、奖项或背书。",
	"comparison":  "仅使用用户提供的双方事实，不添加性能结论或前后效果；无资料时只展示商品。",
	"process":     "仅表现已提供的工艺资料，不虚构工厂、生产步骤或生产环境。",
	"size":        "仅标注用户提供的准确尺寸和单位，不从参考图估算数值。",
	"specs":       "仅排版用户提供的真实规格，缺失字段省略。",
	"accessories": "仅展示用户明确说明且有参考依据的随附物品，不增加赠品。",
	"series":      "仅展示已提供的 SKU 与配色，不新增款式或颜色。",
	"ingredients": "仅使用已提供成分或材质资料，不编造配方或健康声明。",
	"afterSales":  "仅使用用户提供的保障政策，不编造承诺、期限或认证。",
	"usageAdvice": "仅使用真实使用说明；无依据时省略建议文案。",
}
var retouchOptions = map[string]string{
	"gloss":       "增强产品光泽，控制高光和反射，保留原有材质。",
	"blemish":     "修复指定划痕与拍摄瑕疵，不抹除真实纹理、设计刻痕和标识。",
	"clarity":     "提升可见细节清晰度，不臆造像素中不存在的结构。",
	"color":       "校正拍摄偏色，不改变商品原配色或 Logo。",
	"perspective": "修正拍摄透视，不改变商品真实比例和结构。",
}

func validProductTool(tool string) bool {
	switch tool {
	case "product-set", "detail-page", "hot-seller-replicate", "product-retouch", "product-recolor":
		return true
	}
	return false
}

func emptyProductToolOptions(c ProductSetSelection) bool {
	return len(c.ShotTypes) == 0 && len(c.Modules) == 0 && c.Layout == "" && c.Replication == "" &&
		c.ReferenceAssetID == "" && len(c.Optimizations) == 0 && c.TargetColor == "" && c.Region == ""
}

func validateProductReferences(c ProductSetSelection, assets []string) error {
	switch c.Tool {
	case "hot-seller-replicate":
		if len(assets) < 2 || len(assets) > 4 || !validID(c.ReferenceAssetID) ||
			assets[len(assets)-1] != c.ReferenceAssetID {
			return ErrInvalid
		}
		for _, asset := range assets[:len(assets)-1] {
			if asset == c.ReferenceAssetID {
				return ErrInvalid
			}
		}
	case "product-retouch", "product-recolor":
		if len(assets) != 1 {
			return ErrInvalid
		}
	case "", "product-set":
		if len(assets) < 1 || len(assets) > 4 {
			return ErrInvalid
		}
	default:
		if len(assets) < 1 || len(assets) > 3 {
			return ErrInvalid
		}
	}
	return nil
}

func planProductTool(input ProductSetPlanInput) (ProductSetPlan, error) {
	c := input.ProductSet
	if !validProductTool(c.Tool) || productPlatforms[c.Platform] == "" || productLanguages[c.Language] == "" ||
		c.Mode != "custom" || len([]rune(input.Prompt)) > 3000 || c.White != 0 || c.Scene != 0 ||
		c.Selling != 0 || c.Detail != 0 {
		return ProductSetPlan{}, ErrInvalid
	}
	directions, err := productToolDirections(c)
	if err != nil {
		return ProductSetPlan{}, err
	}
	plan := ProductSetPlan{Selection: c, Revision: "ecommerce-tools-v1", Shots: []ProductSetShot{}}
	for _, direction := range directions {
		prompt := fmt.Sprintf(productToolPrompt, productPlatforms[c.Platform], productLanguages[c.Language],
			strings.TrimSpace(input.Prompt), direction.Name, direction.Prompt)
		if c.Language == "none" {
			prompt += "\n不添加任何新文字、数字标注、贴纸或水印；保留商品上已有标识。"
		}
		plan.Shots = append(plan.Shots, ProductSetShot{Kind: direction.Kind, Name: direction.Name, Prompt: prompt})
	}
	return plan, nil
}

const productToolPrompt = `仅以已绑定参考和用户资料为事实依据，保持同一商品的结构、比例、材质、数量与现有标识。
平台意图：%s；新增文案语言：%s；不因语言变化翻译或重绘商品原标签。
用户资料与要求：%s
本张任务：%s。%s
只使用用户明确提供的真实文案、尺寸、成分、功效和政策；资料缺失时省略。
不得新增认证、评分、销量、品牌历史、配件或平台合规保证。`

func productToolDirections(c ProductSetSelection) ([]ProductSetShot, error) {
	switch c.Tool {
	case "detail-page":
		return detailToolDirections(c)
	case "hot-seller-replicate":
		return replicaToolDirections(c)
	case "product-retouch":
		return retouchToolDirections(c)
	case "product-recolor":
		return recolorToolDirections(c)
	}
	return nil, ErrInvalid
}

func detailToolDirections(c ProductSetSelection) ([]ProductSetShot, error) {
	other := c
	other.Modules, other.Layout = nil, ""
	if !emptyProductToolOptions(other) || len(c.Modules) < 1 || len(c.Modules) > 12 || c.Modules[0] != "hero" ||
		(c.Layout != "aplus-web" && c.Layout != "aplus-mobile" && c.Layout != "aplus" && c.Layout != "detail") {
		return nil, ErrInvalid
	}
	seen := map[string]bool{}
	shots := []ProductSetShot{}
	for _, module := range c.Modules {
		if detailModules[module] == "" || seen[module] {
			return nil, ErrInvalid
		}
		seen[module] = true
		prompt := detailDirections[module] + " 整组保持一致的字体、色调、光线与留白，模块独立成图便于纵向组合。"
		if c.Layout == "detail" {
			prompt += "按商品详情页的阅读顺序构图。"
		} else {
			layout := map[string]string{"aplus-web": "桌面横版 A+", "aplus-mobile": "移动端 A+", "aplus": "普通 A+"}
			prompt += "按" + layout[c.Layout] + "模块构图。"
		}
		shots = append(shots, ProductSetShot{Kind: module, Name: detailModules[module], Prompt: prompt})
	}
	return shots, nil
}

func replicaToolDirections(c ProductSetSelection) ([]ProductSetShot, error) {
	other := c
	other.Replication, other.ReferenceAssetID = "", ""
	if !emptyProductToolOptions(other) || (c.Replication != "style" && c.Replication != "high") {
		return nil, ErrInvalid
	}
	direction := "前面的参考图定义待替换商品，最后一张仅定义构图与风格，不沿用其中商品、品牌、标识、文案或水印。"
	if c.Replication == "high" {
		direction += "保留参考图的视觉布局、光线、留白和景别，以用户商品替换主体。"
	} else {
		direction += "仅借鉴整体色调、光线与视觉节奏，重新组织场景和构图。"
	}
	return []ProductSetShot{{Kind: "replica", Name: "爆款复刻", Prompt: direction}}, nil
}

func retouchToolDirections(c ProductSetSelection) ([]ProductSetShot, error) {
	other := c
	other.Optimizations = nil
	if !emptyProductToolOptions(other) || len(c.Optimizations) < 1 || len(c.Optimizations) > 5 {
		return nil, ErrInvalid
	}
	direction := "仅精修原图，保留机位、背景、构图、商品身份与配色；只执行以下优化："
	seen := map[string]bool{}
	for _, option := range c.Optimizations {
		if retouchOptions[option] == "" || seen[option] {
			return nil, ErrInvalid
		}
		seen[option] = true
		direction += retouchOptions[option]
	}
	return []ProductSetShot{{Kind: "retouch", Name: "产品精修", Prompt: direction}}, nil
}

func recolorToolDirections(c ProductSetSelection) ([]ProductSetShot, error) {
	other := c
	other.TargetColor, other.Region = "", ""
	if !emptyProductToolOptions(other) || !productColor.MatchString(c.TargetColor) ||
		strings.TrimSpace(c.Region) == "" || len([]rune(c.Region)) > 120 {
		return nil, ErrInvalid
	}
	direction := fmt.Sprintf("仅将原图的指定部位“%s”改为目标色 %s，保留真实光影、材质、反射和纹理。"+
		"保留其他部位、背景、机位、标识与包装文字，不整体染色。", c.Region, c.TargetColor)
	return []ProductSetShot{{Kind: "recolor", Name: "产品换色", Prompt: direction}}, nil
}
