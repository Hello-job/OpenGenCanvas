package auth

import (
	"strings"
	"testing"
)

func TestPasswordHash(t *testing.T) {
	p := "correct horse 电池 staple"
	a, err := HashPassword(p)
	if err != nil {
		t.Fatal(err)
	}
	b, _ := HashPassword(p)
	if a == b || strings.Contains(a, p) || !verifyPassword(p, a) || verifyPassword(p+"x", a) {
		t.Fatal("password hash or verification failed")
	}
	for _, s := range []string{"", "short", strings.Repeat("a", 129)} {
		if _, err := HashPassword(s); err == nil {
			t.Fatal("accepted invalid length")
		}
	}
	for _, s := range []string{"", hashPrefix + "broken", "$argon2id$v=19$m=4294967295,t=100,p=255$bad$bad"} {
		if verifyPassword(p, s) {
			t.Fatal("accepted malformed hash")
		}
	}
}
func TestNormalizeEmail(t *testing.T) {
	email, err := NormalizeEmail(" ADMIN@Example.com ")
	if err != nil || email != "admin@example.com" {
		t.Fatal(email, err)
	}
	for _, email := range []string{"test", "Display Name <a@b.com>", "a@b.com\r\nBcc: x@y.com"} {
		if _, err := NormalizeEmail(email); err == nil {
			t.Fatal("accepted malformed email")
		}
	}
}
