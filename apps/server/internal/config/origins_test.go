package config

import "testing"

func TestIndependentAdminOrigin(t *testing.T) {
	t.Setenv("PUBLIC_URL", "http://127.0.0.1:3030")
	for _, origin := range []string{"", "http://127.0.0.1:3031"} {
		t.Setenv("ADMIN_PUBLIC_URL", origin)
		var cfg Config
		if err := configureOrigins(&cfg); err != nil || cfg.AdminPublicURL != origin {
			t.Fatalf("valid origin rejected: %v", err)
		}
	}
	for _, origin := range []string{
		"http://localhost:3031", "http://evil.test", "http://127.0.0.1:3031/path",
		"https://127.0.0.1:3031", "http://user:secret@127.0.0.1:3031",
		"http://127.0.0.1:3031?x=1", "null", "*",
	} {
		t.Setenv("ADMIN_PUBLIC_URL", origin)
		var cfg Config
		if err := configureOrigins(&cfg); err == nil {
			t.Fatal("accepted invalid admin origin")
		}
	}
}
