package feishu

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
)

func newCipher(key string) (cipher.AEAD, error) {
	raw, err := base64.StdEncoding.DecodeString(key)
	if err != nil || len(raw) != 32 {
		return nil, errors.New("Feishu requires a valid MODEL_ENCRYPTION_KEY")
	}
	block, err := aes.NewCipher(raw)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}
func (s *Service) seal(value any, purpose string) (string, error) {
	data, err := json.Marshal(value)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, s.cipher.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return "", err
	}
	sealed := s.cipher.Seal(nonce, nonce, data, []byte("feishu:"+purpose))
	return base64.StdEncoding.EncodeToString(sealed), nil
}
func (s *Service) open(value, purpose string, target any) error {
	data, err := base64.StdEncoding.DecodeString(value)
	size := s.cipher.NonceSize()
	if err != nil || len(data) < size {
		return ErrAuthorization
	}
	raw, err := s.cipher.Open(nil, data[:size], data[size:], []byte("feishu:"+purpose))
	if err != nil || json.Unmarshal(raw, target) != nil {
		return ErrAuthorization
	}
	return nil
}
func randomToken() (string, error) {
	var data [32]byte
	if _, err := rand.Read(data[:]); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(data[:]), nil
}
