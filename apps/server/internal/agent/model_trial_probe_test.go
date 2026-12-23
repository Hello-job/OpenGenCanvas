package agent

import "testing"

func TestTrialToolProbeRequiresOneValidCall(t *testing.T) {
	first := `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_a",` +
		`"function":{"name":"validate_trial"}}]}}]}`
	second := `data: {"choices":[{"delta":{"tool_calls":[{"index":0,` +
		`"function":{"arguments":"{\"marker\":\"ok\"}"}}]}}]}`
	if !validTrialToolProbe([]byte(first + "\n" + second)) {
		t.Fatal("missed normalized diagnostic tool call")
	}
	if validTrialToolProbe([]byte(first)) || validTrialToolProbe([]byte(first+"\n"+second+"\n"+second)) {
		t.Fatal("accepted missing or duplicated arguments")
	}
}
