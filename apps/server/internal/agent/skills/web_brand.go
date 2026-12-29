package skills

import "strings"

// The imported sources are pinned in provenance.json. Apply local presentation
// changes to both the entry prompt and the frozen files before computing the
// revision. These changes never touch user prompts, registered provider models,
// licenses, or an archive saved by a previous run.
func webResource(name string, original []byte) []byte {
	return adaptSkillModels(name, webPlatformResource(name, original))
}

func webPlatformResource(name string, original []byte) []byte {
	var text string
	switch name {
	case "brand-system-builder/SKILL.md":
		text = strings.ReplaceAll(string(original), "references/upstream/", "references/opengencanvas/")
	case "brand-system-builder/references/opengencanvas/SKILL.md",
		"brand-system-builder/references/opengencanvas/BENCHMARK.md":
		text = strings.NewReplacer(
			"optimized_for: Lovart Agent Thinking Mode", "adaptation: OpenGenCanvas Agent",
			"Lovart Agent", "OpenGenCanvas Agent",
			"Lovart Brand System Skill", "OpenGenCanvas Brand System Skill",
			"LOVART MODE:", "OPENGENCANVAS MODE:",
		).Replace(string(original))
	case "astra-prompt-optimizer/SKILL.md":
		text = strings.NewReplacer(
			"《MiniMax Design - 手册与指南》", "上游平台手册与指南",
			"MiniMax Design", "OpenGenCanvas",
			"Design", "OpenGenCanvas",
		).Replace(string(original))
	case "reference-video-recreation-workflow/SKILL.md",
		"reference-video-recreation-workflow/references/h3-model-guide.md",
		"product-dynamic-poster-video/SKILL.md", "talking-head-to-animation/SKILL.md",
		"vintage-archive-newsreel/references/design-adapter.md",
		"vintage-archive-newsreel/references/design-adapter.cn.md":
		text = strings.NewReplacer(
			"MiniMax Design 指南说明停止", "停止",
			"MiniMax Design", "OpenGenCanvas",
		).Replace(string(original))
	case "reference-video-recreation-workflow/references/platform-guide.md":
		text = strings.NewReplacer(
			"来源：MiniMax Design 使用指南", "来源：上游平台使用指南",
			"通过 MiniMax Design 平台保存并检查", "仅使用 OpenGenCanvas 实际开放的保存能力并检查结果",
			"MiniMax Design", "OpenGenCanvas",
		).Replace(string(original))
	case "crayon-picture-book-animation/SKILL.md", "crayon-picture-book-animation/references/LESSONS.md":
		text = strings.ReplaceAll(string(original), "在 MiniMax Design 上做", "制作")
	case "brand-kinetic-typography-promo/references/example-reelcraft.json",
		"brand-kinetic-typography-promo/references/example-ideaform.json",
		"brand-kinetic-typography-promo/references/motion-library.md",
		"brand-kinetic-typography-promo/scripts/mgfx_ideaform.py":
		text = strings.NewReplacer(
			" (the MiniMax Design icon shape)", "",
			" (the MiniMax Design icon)", "",
			"films/minimax-design", "references/example-ideaform.json",
			"DESIGN.MINIMAX.CN", "OpenGenCanvas",
			"MINIMAX DESIGN", "OpenGenCanvas",
			"MiniMax Design", "OpenGenCanvas",
		).Replace(string(original))
	default:
		return original
	}
	return []byte(text)
}

// Keep pinned originals available for source verification. The instructions
// for new runs reference these additional files in the same frozen archive.
func webReference(name string) string {
	switch name {
	case "brand-system-builder/references/upstream/SKILL.md":
		return "references/opengencanvas/SKILL.md"
	case "brand-system-builder/references/upstream/BENCHMARK.md":
		return "references/opengencanvas/BENCHMARK.md"
	default:
		return ""
	}
}
