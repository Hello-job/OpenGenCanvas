package models

import (
	"slices"
)

const DigitalHumanTemplateID = "vidu:s2-avatar"

// The Vidu non-realtime voice list covers a different set of IDs than its realtime APIs.
type DigitalHumanVoice struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	SampleURL string `json:"sampleUrl,omitempty"`
}

var avatarVoices = []DigitalHumanVoice{
	{ID: "female-shaonv", Name: "少女音"},
	{ID: "female-chengshu", Name: "成熟女声"},
	{ID: "female-tianmei", Name: "甜美女声"},
	{ID: "male-qn-qingse", Name: "青涩青年"},
	{ID: "male-qn-jingying", Name: "精英青年"},
	{ID: "male-qn-daxuesheng", Name: "男大学生"},
}

func DigitalHumanVoices() []DigitalHumanVoice { return slices.Clone(avatarVoices) }

func ValidDigitalHumanVoice(id string) bool {
	return slices.ContainsFunc(avatarVoices, func(v DigitalHumanVoice) bool { return v.ID == id })
}

func viduAvatarTemplate() Template {
	return Template{
		PublicModel: PublicModel{ID: DigitalHumanTemplateID, Revision: "vidu-s2-avatar-v1",
			Name: "Vidu S2 数字人", Kind: "video", Icon: "vidu", AvatarMode: "portrait-audio",
			Fields: []Field{{Key: "resolution", Label: "分辨率", Kind: "choices", Default: "540p",
				Options: []Option{{Value: "540p", Label: "540p"}, {Value: "720p", Label: "720p"}}}}},
		Provider: "vidu", Adapter: "vidu-s2-avatar", UpstreamModel: "vidu-s2",
		Source: "https://platform.vidu.com/vidu-stream/doc/s2-avatar/async/parameters",
		Execution: &MediaProtocol{
			AvatarMode: "portrait-audio", Path: "/ent/s_avatar/offline",
			Parameters: map[string]string{"resolution": "resolution"},
			ImageField: "image", MinImages: 1, MaxImages: 1, PromptLimit: 10000,
		},
	}
}
