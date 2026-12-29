package models

import (
	"testing"

	"opengencanvas.local/server/internal/platform"
)

func TestNativeVideoRequiresProfileLimitAndEvidence(t *testing.T) {
	c := defaultChatConfig()
	limit := 2
	c.SupportsVideos = true
	c.MaxVideos = &limit
	c.CapabilitySource = "https://docs.apimart.ai/en/api-reference/texts/gemini/quickstart"
	if validateChatConfig(c, false) == nil {
		t.Fatal("chat profile accepted native video")
	}
	c.CompatibilityProfile = "gemini-native-v1"
	if err := validateChatConfig(c, false); err != nil {
		t.Fatal(err)
	}
	c.MaxVideos = nil
	if validateChatConfig(c, false) == nil {
		t.Fatal("missing video budget accepted")
	}
	c.MaxVideos = &limit
	c.CapabilitySource = ""
	if validateChatConfig(c, false) == nil {
		t.Fatal("missing evidence accepted")
	}
}

func TestVisionRequiresCapabilityEvidenceAndCompatibleProfile(t *testing.T) {
	c := defaultChatConfig()
	c.SupportsImages = true
	limit := 2
	c.MaxImages = &limit
	if validateChatConfig(c, false) == nil {
		t.Fatal("vision without evidence accepted")
	}
	c.CapabilitySource = "Reviewed supplier specification"
	if err := validateChatConfig(c, false); err != nil {
		t.Fatal(err)
	}
	c.CompatibilityProfile = "deepseek-chat-v1"
	if validateChatConfig(c, false) == nil {
		t.Fatal("vision on text-only profile accepted")
	}
}

func TestVisionImageLimitValidation(t *testing.T) {
	c := defaultChatConfig()
	c.SupportsImages = true
	c.CapabilitySource = "Reviewed supplier specification"
	if err := validateChatConfig(c, false); err != nil {
		t.Fatal("platform inheritance rejected", err)
	}
	for _, limit := range []int{-1, 0, 33} {
		c.MaxImages = &limit
		if validateChatConfig(c, false) == nil {
			t.Fatalf("invalid limit %d accepted", limit)
		}
	}
	for _, limit := range []int{1, 2, 32} {
		c.MaxImages = &limit
		if err := validateChatConfig(c, false); err != nil {
			t.Fatal(err)
		}
		if c.ImageLimit() != limit {
			t.Fatal("configured limit lost")
		}
	}
	c.MaxImages = nil
	if c.ImageLimit() != 4 {
		t.Fatal("legacy snapshot limit changed")
	}
	c.SupportsImages = false
	if c.ImageLimit() != 0 {
		t.Fatal("text model accepts pixels")
	}
	limit := 1
	c.MaxImages = &limit
	if validateChatConfig(c, false) == nil {
		t.Fatal("text model positive limit accepted")
	}
}

func TestChatDocumentOverridesAndRouteFiltering(t *testing.T) {
	r := platform.Defaults().Resource
	c := defaultChatConfig()
	for _, n := range []int{-1, 33} {
		c.MaxDocuments = &n
		if validateChatConfig(c, false) == nil {
			t.Fatal("invalid document count", n)
		}
	}
	zero, two, four := 0, 2, 4
	c.MaxDocuments = &zero
	if err := validateChatConfig(c, false); err != nil {
		t.Fatal(err)
	}
	c.resolveAttachments(r)
	request := RouteIntent{DocumentCount: 1, LargestDocumentBytes: 2 << 20, DocumentBytes: 2 << 20}
	d := PricingDefinition{Chat: &c, PublicModel: PublicModel{Kind: "chat"}}
	if ChatMismatch(d, request) == "" || ChatMismatch(d, RouteIntent{}) != "" {
		t.Fatal("disabled channel matched documents or blocked plain text")
	}
	c.MaxDocuments, c.MaxDocumentMB, c.MaxDocumentsMB = &two, &four, &two
	if validateChatConfig(c, false) == nil {
		t.Fatal("inconsistent limits accepted")
	}
	c.MaxDocumentMB = nil
	c.resolveAttachments(r)
	if ChatMismatch(d, request) != "" || c.documentLimits().SingleMB != 2 {
		t.Fatal("exact boundary rejected")
	}
	request.DocumentBytes++
	if ChatMismatch(d, request) == "" {
		t.Fatal("oversize document route admitted")
	}
}
