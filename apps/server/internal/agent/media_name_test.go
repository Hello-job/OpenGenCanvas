package agent

import (
	"strings"
	"testing"
)

func TestMediaOutputNames(t *testing.T) {
	for _, name := range []string{"正面主图", "45°立体图", "开箱结构图 · 白露"} {
		input := mediaToolInput{Kind: "image", Prompt: "包装视图", Name: name}
		if !input.valid() || mediaOutputName(name, "image", input.Prompt) != name {
			t.Fatal("output purpose cannot name the generated node")
		}
	}
	for _, name := range []string{strings.Repeat("图", 201), "用途\x00名称"} {
		if (mediaToolInput{Kind: "image", Prompt: "包装视图", Name: name}).valid() {
			t.Fatal("invalid output name accepted")
		}
	}
	for _, tc := range []struct{ prompt, want string }{
		{"参考图是同一包装的45°定稿，本图仅改变为正面主图。包装：同一个瓶盒", "正面主图"},
		{"参考图是同一包装的定稿，本图仅改变为背面信息图。保持正面品牌", "背面信息图"},
		{"本图仅改变为侧面视图。包装：不改变正面比例", "侧面视图"},
		{"本图仅改变为开箱结构图。只改变开合", "开箱结构图"},
		{"本图仅改变为材质工艺细节特写。画面清晰", "材质工艺细节"},
		{"本图仅改变为使用场景图。参考45°基准", "使用场景图"},
		{"本图仅改变为电商平台主图（首图）。不改变正面", "电商主图"},
		{"本图仅改变为电商卖点图——材质工艺。主体：玻璃", "电商卖点图 · 材质工艺"},
		{"本图仅改变为电商详情页横幅。横构图", "电商详情页横幅"},
		{"包装方案，图片用途：angle；固定同一包装", "45°立体图"},
		{"概念香水包装视觉样稿，45° 立体展示图。瓶盒组合", "45°立体图"},
		{"暮色中的玻璃花瓶。保持透明", "暮色中的玻璃花瓶"},
		{"portrait on a grey background", "portrait on a grey background"},
	} {
		for _, name := range []string{"", "图片节点"} {
			if got := mediaOutputName(name, "image", tc.prompt); got != tc.want {
				t.Errorf("%q: got %q want %q", tc.prompt, got, tc.want)
			}
		}
	}
}
