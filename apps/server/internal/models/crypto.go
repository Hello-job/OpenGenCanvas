package models

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"errors"
)

// Each ciphertext is authenticated against its connection ID; it cannot be swapped between rows.
func cipherFor(encoded string) (cipher.AEAD, error) {
	key, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || len(key) != 32 {
		return nil, errors.New("MODEL_ENCRYPTION_KEY must be a base64 encoded 32-byte key")
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}
func seal(a cipher.AEAD, id, secret string) []byte {
	nonce := make([]byte, a.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		panic("random source unavailable")
	}
	return a.Seal(nonce, nonce, []byte(secret), []byte(id))
}
func open(a cipher.AEAD, id string, data []byte) ([]byte, error) {
	if len(data) < a.NonceSize() {
		return nil, ErrKey
	}
	raw, err := a.Open(nil, data[:a.NonceSize()], data[a.NonceSize():], []byte(id))
	if err != nil {
		return nil, ErrKey
	}
	return raw, nil
}
