package skills

import (
	"bytes"
	"path"
	"regexp"
	"strings"
)

// Model preferences belong to the run. Adapt the reviewed teaching material
// before hashing, including references read later via read_skill_file. Never
// apply these rules to model catalogs, user input, or historical snapshots.
const skillModelRule = "优先使用用户选择的模型，未指定时用 list_available_models 从本轮已启用的候选中按所需能力匹配。"
const skillModelRuleEN = "Honor the user's model choice. Otherwise " +
	"match eligible candidates by capability with list_available_models."

func webResourcePath(name string) string {
	switch name {
	case "scripts/test_minimax_release.py":
		return "scripts/test_skill_release.py"
	case "references/minimax-h3-multi-ref.md":
		return "references/video-multi-ref.md"
	}
	return name
}

var (
	chineseText     = regexp.MustCompile(`[\p{Han}]`)
	videoName       = strings.NewReplacer("MiniMax H3", "H3", "MiniMax-H3", "H3")
	modelPreference = regexp.MustCompile("(?:默认(?:视频模型为|生视频模型：|视频片段生成用|视频调用使用|始终推荐直接使用|优先使用|面向" +
		"|调用|使用|用|为|生成用|指定使用)?|优先(?:推荐|使用|用)?|推荐(?:使用)?|首选|指定使用|默认模型是)" +
		" *[*\x60]*(?:H3(?: Image)?|Seedream|NanoBanana Pro)[*\x60]*")
	automaticSwitch = regexp.MustCompile("(?:仍失败|再次失败|重试失败|仍然失败|失败后|失败时|失败针对原因|失败按原因|失败先|随后|仍受阻|再失败)" +
		"[^。；\n]{0,24}(?:切换|换用|改用|转用|更换)[^。；\n]{0,42}模型[^。；\n]*")
)

// Keep sample prompts and production steps. Replace the few provider-specific
// gates as whole instructions so they cannot still force a choice or retry.
func modelGate(line string) string {
	switch {
	case strings.Contains(line, "模型默认使用 MiniMax H3。用户明确指定其他模型时，先核验其当前参考"):
		_, rest, _ := strings.Cut(line, "图片和独立音频")
		return skillModelRule + "核验参考、时长、格式与声音能力。图片和独立音频" + rest
	case strings.Contains(line, "只有用户明确选择、H3 不可用"):
		return "- 已选模型不满足要求时说明能力缺口，未经用户确认不替换。"
	case strings.Contains(line, "SD 2.0") && strings.Contains(line, "MiniMax"):
		if _, rest, ok := strings.Cut(line, "复用已确认简报"); ok {
			return skillModelRule + "复用已确认简报" + rest
		}
		if _, rest, ok := strings.Cut(line, "Reuse confirmed intake"); ok {
			return skillModelRuleEN + " Reuse confirmed intake" + rest
		}
		if strings.Contains(line, "模型") {
			return "- " + skillModelRule
		}
		return "- " + skillModelRuleEN
	case strings.Contains(line, "推荐 **MiniMax H3 Image**"), strings.Contains(line, "生图指定使用 **MiniMax"),
		strings.Contains(line, "默认模型是 MiniMax"),
		strings.Contains(line, "它是图像模型的显示名称"), strings.Contains(line, "生图推荐 Seedream，生视频推荐"):
		return "- " + skillModelRule
	case strings.Contains(line, "启动问询时不要让用户选择视频模型"), strings.Contains(line, "其他视频模型只在用户明确选择、H3"),
		strings.Contains(line, "If the user already names H3"),
		strings.Contains(line, "https://huggingface.co/MiniMaxAI/"),
		strings.Contains(line, "https://platform.minimax."), line == "creator: MiniMax":
		return ""
	}
	if before, _, found := strings.Cut(line, "视频模型不是启动问询问题："); found {
		return before + skillModelRule
	}
	return line
}

var englishModelTerms = strings.NewReplacer(
	"H3 is the user-requested default video model; confirm another model if H3 is unavailable.", skillModelRuleEN,
	"Image and motion outputs use H3 as the default video path; an explicitly selected alternative is "+
		"capability-checked, retried once on failure, then replaced by another available model.", skillModelRuleEN,
	"Default video model: H3.", skillModelRuleEN,
	"confirm H3 as the default or an explicitly selected alternate model",
	"verify that the chosen video model supports the shot",
	"H3 is the default", "use the user's choice or match by capability",
	"\x60H3\x60 by default", "match by capability",
	"H3 by default", "match by capability",
	"prefer H3", "use a compatible video model", "Recommend H3", "Check video capabilities",
	"H3 synchronized audio is on by default.", "Verify synchronized audio support before requesting it.",
	"H3 Image", "image model", "H3 video", "video", "H3 prompt", "video prompt",
	"H3", "video model",
	"then switch to another available model", "then report the failure and ask before changing models",
)

var modelInstructions = strings.NewReplacer(
	"核验锁定输入与参数后切换其他兼容模型", "核验输入和参数，征得用户同意后才可更换模型",
	"优先选择可用的默认视频模型路径", "按用户选择和能力匹配视频模型",
	"默认视频模型为 the platform’s currently available video capability 全能参考模式", "按用户选择和能力匹配视频模型，确认支持所需参考模式",
	"默认视频模型；其他模型需用户明确选择并先做能力检查", "填入实际匹配的 modelId",
	"默认视频模型和参考模式不变", "沿用本轮确认的模型和参考模式",
	"backend=H3 且 generation_mode=platform-supported reference mode 为默认", "按本轮候选核对模型和参考模式",
	"视频模型默认使用 H3。", skillModelRule,
	"视频生成默认使用 H3。", skillModelRule,
	"视频默认使用 H3。", skillModelRule,
	"默认视频模型为 H3", "视频模型按用户选择和能力匹配",
	"默认使用 H3 作为推荐视频模型", "按用户选择和能力匹配视频模型",
	"默认以 H3 为目标", "按目标模型能力编写",
	"生图推荐Seedream，视频推荐H3", "图像与视频均按用户选择和能力匹配",
	"视频提示词未指定平台时默认面向 H3，用户要求通用版或其他模型时遵从；图片提示词默认面向 Seedream", "根据用户要求和当前模型能力编写图像与视频提示词",
	"默认开启 H3 同步音频", "仅在目标模型支持且用户需要时启用同步音频",
	"官方 H3 提示词", "目标模型支持的视频提示词",
)
var skillModelTerms = strings.NewReplacer(
	"references/minimax-h3-multi-ref.md", "references/video-multi-ref.md",
	"minimax_h3_video_generation", "ogc_create_media",
	"H3 Image", "图像模型",
	"MiniMax H", "OpenGenCanvas H", "“MiniMax ”", "“OpenGenCanvas ”", "MiniMax / H3 / 001", "OpenGenCanvas / 001",
	"；MiniMax品牌才优先紫色", "",
	"当前 MiniMax 音色目录", "本轮 list_audio_voices 返回的音色目录",
	"minimax/music-2.6", "<eligible music model ID>", "MiniMax Music 2.6", "Music model",
	"(MiniMax  ", "(Music    ", "MiniMax speech", "speech synthesis",
	"MiniMax 官方", "上游", "MiniMax官方", "上游",
	"H3 默认输出原生立体声", "需要立体声时核对模型与实际音轨",
	"输出帧率为 24 FPS", "按项目要求和实际能力确认输出帧率",
	"不用于其他模型，也不替代", "不替代",
	"只使用官方 H3 格式", "遵循目标模型支持的格式",
	"官方 H3", "目标模型的", "H3 基础约束", "制作参考（以本轮模型实际能力为准）",
	"默认视频生成模型：\x60H3\x60", "视频模型按本轮选择与能力匹配",
	"默认视频生成", "视频生成",
	"H3 视频", "视频", "H3视频", "视频", "H3 提示词", "视频提示词", "H3提示词", "视频提示词",
	"H3 模型", "视频模型", "H3模型", "视频模型", "H3 prompt", "video prompt",
	"H3 生成", "视频生成", "H3 镜头", "视频镜头", "H3 片段", "视频片段",
	"H3", "视频模型",
)

func hasModelTerms(text string) bool {
	for _, term := range []string{"MiniMax", "MINIMAX", "minimax", "H3", "Seedream", "NanoBanana",
		"默认视频模型", "切换其他兼容模型", "输出帧率为 24 FPS"} {
		if strings.Contains(text, term) {
			return true
		}
	}
	return false
}

func adaptSkillModels(name string, body []byte) []byte {
	if name == "knowledge-diagram-generator/scripts/validate.py" {
		return bytes.ReplaceAll(body,
			[]byte("check('MiniMax H3 Image' in runtimes[0], 'user-facing recommended model explicit')"),
			[]byte("check('list_available_models' in runtimes[0], 'model capability lookup explicit')"))
	}
	if path.Ext(name) != ".md" && path.Base(name) != "meta.yaml" {
		return body
	}
	if name == "3d-animation-short-generator/references/model-selection.md" {
		// The original introduction hard-codes price comparisons, a two-model
		// picker and unsupported audio/resolution promises.
		if _, rest, ok := strings.Cut(string(body), "- Match project / custom resolution"); ok {
			body = []byte("# Video model selection and prompt shaping\n\n" + skillModelRuleEN +
				" Check reference inputs, shot length and resolution. " +
				"Verify dialogue or narration support when requested. Offer only supported resolutions.\n" + rest)
		}
	}
	if !hasModelTerms(string(body)) {
		return body
	}
	lines := strings.Split(string(body), "\n")
	for i, line := range lines {
		if strings.Contains(line, "H2/H3") || strings.HasPrefix(line, "author-") {
			continue
		}
		if !hasModelTerms(line) && !strings.Contains(line, "失败") {
			continue
		}
		line = modelGate(line)
		line = videoName.Replace(line)
		if !chineseText.MatchString(line) {
			line = englishModelTerms.Replace(line)
		} else {
			line = modelInstructions.Replace(line)
			line = modelPreference.ReplaceAllString(line, "按用户选择和能力匹配模型")
		}
		line = skillModelTerms.Replace(line)
		if strings.Contains(line, "切换") || strings.Contains(line, "换用") ||
			strings.Contains(line, "改用") || strings.Contains(line, "转用") || strings.Contains(line, "更换") {
			line = automaticSwitch.ReplaceAllString(line, "仍失败时说明原因并等待用户决定")
		}
		lines[i] = line
	}
	return []byte(strings.Join(lines, "\n"))
}
