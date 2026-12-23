package models

import (
	"bytes"
	"encoding/base64"
	"testing"
)

func TestCredentialEncryption(t *testing.T) {
	key := base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{1}, 32))
	a, e := cipherFor(key)
	if e != nil {
		t.Fatal(e)
	}
	one, two := seal(a, "connection-a", "private-api-key"), seal(a, "connection-a", "private-api-key")
	if bytes.Equal(one, two) || bytes.Contains(one, []byte("private-api-key")) {
		t.Fatal("credential is not independently encrypted")
	}
	if raw, e := open(a, "connection-a", one); e != nil || string(raw) != "private-api-key" {
		t.Fatal("cannot decrypt")
	}
	if _, e := open(a, "connection-b", one); e == nil {
		t.Fatal("ciphertext swapped between connections")
	}
	one[len(one)-1] ^= 1
	if _, e := open(a, "connection-a", one); e == nil {
		t.Fatal("tamper accepted")
	}
	if _, e := cipherFor("bad-key"); e == nil {
		t.Fatal("bad key accepted")
	}
}
func TestEndpointAndCatalog(t *testing.T) {
	for _, value := range []string{"http://api.apimart.ai/v1", "https://user:secret@api.apimart.ai/v1", "https://127.0.0.1/v1", "https://api.apimart.ai/v1?key=secret", "https://169.254.169.254/v1", "https://gateway.local/v1"} {
		if _, e := endpoint("apimart", value); e == nil {
			t.Fatal("invalid endpoint accepted")
		}
	}
	if _, e := endpoint("apimart", "https://gateway.example.com/v1"); e != nil {
		t.Fatal("custom public HTTPS endpoint rejected")
	}
	ids := map[string]bool{}
	for _, template := range Catalog() {
		if ids[template.ID] || template.Adapter == "" || (template.Kind != "chat" && (template.Execution == nil || template.Execution.UnavailableReason == "") && (template.UpstreamModel == "" || len(template.Fields) == 0)) {
			t.Fatal("invalid catalog")
		}
		ids[template.ID] = true
	}
}
