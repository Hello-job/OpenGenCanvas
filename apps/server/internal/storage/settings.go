package storage

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/outbound"
	"opengencanvas.local/server/internal/platform"
)

var ErrUnavailable = errors.New("storage_unavailable")
var ErrTest = errors.New("storage_test_failed")

type executionCipher interface {
	Configured() bool
	SealExecution(string, any) ([]byte, error)
	OpenExecution(string, []byte, any) error
}

// Store owns local confinement and the native OSS/COS clients. Every archived
// object names its immutable profile; changing the active profile never moves files.
type Store struct {
	root   string
	db     *gorm.DB
	cipher executionCipher
	client *http.Client
}

func New(db *gorm.DB, cipher executionCipher, root, dns string) (*Store, error) {
	s, e := NewLocal(root)
	if e != nil {
		return nil, e
	}
	client, e := outbound.NewClientWithDNS(dns)
	if e != nil {
		return nil, e
	}
	s.db, s.cipher, s.client = db, cipher, client
	return s, nil
}

type Config struct {
	Provider               string `json:"provider"`
	Region                 string `json:"region"`
	Bucket                 string `json:"bucket"`
	PathPrefix             string `json:"pathPrefix"`
	TransferTimeoutSeconds int    `json:"transferTimeoutSeconds"`
	AccessKeyID            string `json:"accessKeyId"`
	AccessKeySecret        string `json:"accessKeySecret"`
}
type Setting struct {
	Version                int64      `json:"version"`
	UpdatedAt              time.Time  `json:"updatedAt"`
	Provider               string     `json:"provider"`
	Region                 string     `json:"region"`
	Bucket                 string     `json:"bucket"`
	PathPrefix             string     `json:"pathPrefix"`
	Endpoint               string     `json:"endpoint"`
	LocalPath              string     `json:"localPath"`
	TransferTimeoutSeconds int        `json:"transferTimeoutSeconds"`
	HasAccessKeyID         bool       `json:"hasAccessKeyId"`
	HasAccessKeySecret     bool       `json:"hasAccessKeySecret"`
	EncryptionConfigured   bool       `json:"encryptionConfigured"`
	LastTestedAt           *time.Time `json:"lastTestedAt,omitempty"`
	LastTestOK             bool       `json:"lastTestOK"`
	LastTestError          string     `json:"lastTestError"`
}
type UpdateInput struct {
	Version int64 `json:"version"`
	Config
}
type Profile struct {
	ID              string `gorm:"primaryKey"`
	Provider        string
	EncryptedConfig []byte
	CreatedAt       time.Time
}

func (Profile) TableName() string { return "storage_profiles" }

type selection struct {
	ProfileID     string     `json:"profileId"`
	LastTestedAt  *time.Time `json:"lastTestedAt,omitempty"`
	LastTestOK    bool       `json:"lastTestOK"`
	LastTestError string     `json:"lastTestError"`
}

func localConfig() Config {
	return Config{Provider: "local", PathPrefix: "opengencanvas", TransferTimeoutSeconds: 120}
}
func (s *Store) profile(ctx context.Context, id string) (Config, error) {
	if id == "" {
		return localConfig(), nil
	}
	if s.db == nil || s.cipher == nil || !s.cipher.Configured() {
		return Config{}, ErrUnavailable
	}
	var row Profile
	if e := s.db.WithContext(ctx).First(&row, "id = ?", id).Error; e != nil {
		return Config{}, ErrUnavailable
	}
	var cfg Config
	if s.cipher.OpenExecution("storage-profile:"+id, row.EncryptedConfig, &cfg) != nil || cfg.Provider != row.Provider || validateConfig(cfg) != nil {
		return Config{}, ErrUnavailable
	}
	return cfg, nil
}
func readSelection(tx *gorm.DB) (platform.Setting, selection, error) {
	var row platform.Setting
	if e := tx.First(&row, "key = ?", "storage").Error; e != nil {
		return row, selection{}, e
	}
	var selected selection
	if json.Unmarshal([]byte(row.Value), &selected) != nil {
		return row, selected, ErrUnavailable
	}
	return row, selected, nil
}
func (s *Store) ActiveProfile(tx *gorm.DB) (*string, error) {
	if s.db == nil {
		return nil, nil
	}
	_, value, e := readSelection(tx)
	if e != nil {
		return nil, e
	}
	if value.ProfileID == "" {
		return nil, nil
	}
	return &value.ProfileID, nil
}
func (s *Store) Get(ctx context.Context) (Setting, error) {
	row, value, e := readSelection(s.db.WithContext(ctx))
	if e != nil {
		return Setting{}, e
	}
	cfg, e := s.profile(ctx, value.ProfileID)
	if e != nil {
		return Setting{}, e
	}
	return s.public(row, value, cfg), nil
}
func (s *Store) public(row platform.Setting, value selection, cfg Config) Setting {
	return Setting{Version: row.Version, UpdatedAt: row.UpdatedAt, Provider: cfg.Provider, Region: cfg.Region, Bucket: cfg.Bucket, PathPrefix: cfg.PathPrefix, Endpoint: objectEndpoint(cfg), LocalPath: s.root, TransferTimeoutSeconds: cfg.TransferTimeoutSeconds, HasAccessKeyID: cfg.AccessKeyID != "", HasAccessKeySecret: cfg.AccessKeySecret != "", EncryptionConfigured: s.cipher != nil && s.cipher.Configured(), LastTestedAt: value.LastTestedAt, LastTestOK: value.LastTestOK, LastTestError: value.LastTestError}
}

var regionPattern = regexp.MustCompile(`^[a-z][a-z0-9-]{1,62}[a-z0-9]$`)
var bucketPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$`)
var prefixPattern = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9/_-]{0,127}$`)
var cosBucketPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9-]*-[0-9]{5,20}$`)

func validateConfig(c Config) error {
	if c.Provider == "local" {
		return nil
	}
	if (c.Provider != "oss" && c.Provider != "cos") || !regionPattern.MatchString(c.Region) || !bucketPattern.MatchString(c.Bucket) || !prefixPattern.MatchString(c.PathPrefix) || strings.Contains(c.PathPrefix, "//") || strings.HasSuffix(c.PathPrefix, "/") || len(c.AccessKeyID) < 1 || len(c.AccessKeyID) > 256 || len(c.AccessKeySecret) < 1 || len(c.AccessKeySecret) > 512 || strings.ContainsAny(c.AccessKeyID+c.AccessKeySecret, "\r\n\x00") || c.TransferTimeoutSeconds < 10 || c.TransferTimeoutSeconds > 600 {
		return platform.ErrInvalid
	}
	if c.Provider == "cos" && !cosBucketPattern.MatchString(c.Bucket) {
		return platform.ErrInvalid
	}
	return nil
}
func profileID() string {
	var b [16]byte
	if _, e := rand.Read(b[:]); e != nil {
		panic("random source unavailable")
	}
	b[6] = (b[6] & 15) | 64
	b[8] = (b[8] & 63) | 128
	v := hex.EncodeToString(b[:])
	return v[:8] + "-" + v[8:12] + "-" + v[12:16] + "-" + v[16:20] + "-" + v[20:]
}
func (s *Store) Update(ctx context.Context, actor string, in UpdateInput) (Setting, error) {
	var out Setting
	e := s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := platform.RequireAdmin(tx, actor); e != nil {
			return e
		}
		var row platform.Setting
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&row, "key = ?", "storage").Error; e != nil {
			return e
		}
		if row.Version != in.Version {
			return platform.ErrConflict
		}
		var previous selection
		if json.Unmarshal([]byte(row.Value), &previous) != nil {
			return ErrUnavailable
		}
		cfg := in.Config
		cfg.Region, cfg.Bucket, cfg.PathPrefix = strings.TrimSpace(cfg.Region), strings.TrimSpace(cfg.Bucket), strings.Trim(strings.TrimSpace(cfg.PathPrefix), "/")
		if cfg.Provider == "local" {
			cfg = localConfig()
		} else {
			if s.cipher == nil || !s.cipher.Configured() {
				return ErrUnavailable
			}
			old, e := s.profile(ctx, previous.ProfileID)
			if e != nil {
				return e
			}
			if old.Provider == cfg.Provider {
				if cfg.AccessKeyID == "" {
					cfg.AccessKeyID = old.AccessKeyID
				}
				if cfg.AccessKeySecret == "" {
					cfg.AccessKeySecret = old.AccessKeySecret
				}
			}
		}
		if e := validateConfig(cfg); e != nil {
			return e
		}
		selected := selection{}
		if cfg.Provider != "local" {
			id := profileID()
			encrypted, e := s.cipher.SealExecution("storage-profile:"+id, cfg)
			if e != nil {
				return ErrUnavailable
			}
			if e := tx.Create(&Profile{ID: id, Provider: cfg.Provider, EncryptedConfig: encrypted}).Error; e != nil {
				return e
			}
			selected.ProfileID = id
		}
		data, e := json.Marshal(selected)
		if e != nil {
			return e
		}
		row.Value, row.Version, row.UpdatedBy, row.UpdatedAt = string(data), row.Version+1, &actor, time.Now().UTC()
		if e := tx.Save(&row).Error; e != nil {
			return e
		}
		out = s.public(row, selected, cfg)
		// Audit the public projection, never the submitted credentials or ciphertext.
		audit, e := json.Marshal(out)
		if e != nil {
			return e
		}
		return tx.Create(&platform.Audit{SettingKey: row.Key, Version: row.Version, ActorID: actor, PublicValue: string(audit)}).Error
	})
	return out, e
}
