package models

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
)

func Fingerprint(value any) string {
	raw, _ := json.Marshal(value)
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:16])
}
