package generation

import (
	"fmt"
	"strings"
)

var productShotDirections = map[string]ProductSetShot{
	"white":       {Name: "白底图", Prompt: "白色背景，完整展示商品轮廓和接触阴影。"},
	"poster":      {Name: "产品海报", Prompt: "以商品为主角设计海报的构图、留白和光影，仅使用明确提供的文案。"},
	"photography": {Name: "商品摄影", Prompt: "棚拍静物，用布光和背景层次呈现商品材质与轮廓。"},
	"scene":       {Name: "场景展示", Prompt: "将商品放进符合其用途的场景，保持真实比例。"},
	"detail":      {Name: "细节特写", Prompt: "放大原图可见的结构、工艺或纹理，保留商品身份。"},
	"ingredients": {Name: "成分解析", Prompt: "只展示用户明确提供的成分与材料；缺少资料时只表现可见材质。"},
	"comparison":  {Name: "效果对比", Prompt: "只比较资料证实的差异；缺少对比依据时展示同一商品的不同角度。"},
	"size":        {Name: "尺寸", Prompt: "仅标注用户提供的尺寸和单位；缺少数值时用正侧视图展示外形。"},
	"specs":       {Name: "规格表", Prompt: "将用户明确提供的规格配合实物排版；未知项目省略，不推断参数。"},
}

func planSelectedShotTypes(input ProductSetPlanInput) (ProductSetPlan, error) {
	c := input.ProductSet
	selected := c.ShotTypes
	c.ShotTypes = nil
	if !emptyProductToolOptions(c) || len(selected) == 0 || len(selected) > len(productShotDirections) ||
		c.White != 0 || c.Scene != 0 || c.Selling != 0 || c.Detail != 0 ||
		productPlatforms[c.Platform] == "" || productLanguages[c.Language] == "" || len([]rune(input.Prompt)) > 3000 {
		return ProductSetPlan{}, ErrInvalid
	}
	plan := ProductSetPlan{Selection: input.ProductSet, Revision: "product-set-types-v3"}
	seen := make(map[string]bool, len(selected))
	for _, kind := range selected {
		shot, ok := productShotDirections[kind]
		if !ok || seen[kind] {
			return ProductSetPlan{}, ErrInvalid
		}
		seen[kind] = true
		shot.Kind = kind
		shot.Prompt = fmt.Sprintf(productSetPrompt, productPlatforms[c.Platform], strings.TrimSpace(input.Prompt),
			shot.Name, 1, 1, shot.Prompt, productLanguages[c.Language])
		shot.Prompt += "\n以第一张参考图为商品主图，后续参考图仅补充同一商品的角度和细节。"
		if c.Language == "none" {
			shot.Prompt += "禁止任何新增文字、数字和标签。"
		}
		plan.Shots = append(plan.Shots, shot)
	}
	return plan, nil
}
