package models

import (
	"testing"
)

func TestScriptAdmissionUsesBindingPermission(t *testing.T) {
	config := ChatConfig{}
	d := PricingDefinition{PublicModel: PublicModel{Kind: "chat"}, Chat: &config, UpstreamModel: "gpt-6.1-sol"}
	in := RouteIntent{ChatScope: "script"}
	if ChatMismatch(d, in) == "" {
		t.Fatal("a name alone cannot grant access")
	}
	config.AllowScript = true
	d.UpstreamModel = "self-hosted-text"
	if ChatMismatch(d, in) != "" {
		t.Fatal("approved relay alias blocked")
	}
	in.NativeVideo = true
	if ChatMismatch(d, in) == "" {
		t.Fatal("script permission bypassed native input requirements")
	}
}
