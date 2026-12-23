package agent

import "strings"

var mediaPurposeNames = []struct {
	name    string
	aliases []string
}{
	{"电商详情页横幅", []string{"电商详情页横幅", "详情页横幅"}},
	{"电商主图", []string{"电商平台主图", "平台主图", "电商主图"}},
	{"电商卖点图", []string{"电商卖点图", "卖点图", "selling-point"}},
	{"开箱结构图", []string{"开箱结构图", "开箱图", "unboxing"}},
	{"材质工艺细节", []string{"材质工艺细节", "材质工艺微距", "包装印刷工艺微距", "detail"}},
	{"背面信息图", []string{"背面信息图", "背面图", "back"}},
	{"侧面视图", []string{"侧面视图", "侧视图", "side"}},
	{"尺寸规格图", []string{"尺寸规格", "尺寸示意图", "specification"}},
	{"系列 SKU 图", []string{"系列SKU", "系列 SKU", "SKU并列", "lineup"}},
	{"使用场景图", []string{"使用场景图", "使用场景", "context"}},
	{"正面主图", []string{"正面主图", "正面平铺正视图", "正面图", "front"}},
	{"45°立体图", []string{"45°立体图", "45° 立体图", "45° 立体展示图", "45°立体展示图", "angle"}},
}

// An omitted batch label must not become a generic canvas type. Explicit names
// win; legacy calls derive a concise purpose from their own prompt, never a model call.
func mediaOutputName(name, kind, prompt string) string {
	name = strings.TrimSpace(name)
	if name != "" && name != "图片节点" && name != "视频节点" {
		return name
	}
	purpose := mediaPurposeText(prompt)
	for _, role := range mediaPurposeNames {
		for _, alias := range role.aliases {
			if !strings.Contains(purpose, alias) || (alias[0] >= 'a' && alias[0] <= 'z' && purpose != alias) {
				continue
			}
			if role.name == "电商卖点图" {
				suffix := strings.Trim(purpose[strings.Index(purpose, alias)+len(alias):], " —·-：:")
				if suffix != "" && len([]rune(suffix)) <= 16 {
					return role.name + " · " + suffix
				}
			}
			return role.name
		}
	}
	if purpose != "" {
		return clipText(purpose, 36)
	}
	return map[string]string{"image": "生成图片", "video": "生成视频", "audio": "生成音频"}[kind]
}

func mediaPurposeText(prompt string) string {
	for _, marker := range []string{"本图仅改变为", "本图用途：", "图片用途：", "图片用途:", "用途："} {
		if index := strings.Index(prompt, marker); index >= 0 {
			prompt = prompt[index+len(marker):]
			break
		}
	}
	if index := strings.IndexAny(prompt, "。.!！?？\n；;"); index >= 0 {
		prompt = prompt[:index]
	}
	if index := strings.IndexAny(prompt, "（("); index >= 0 {
		prompt = prompt[:index]
	}
	return strings.TrimSpace(prompt)
}
