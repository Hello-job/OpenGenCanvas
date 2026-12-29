package toolmedia

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"regexp"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/storage"
)

const settingKey = "tool_media"
const ImageLimit = 8 << 20
const VideoLimit = 64 << 20

var slotPattern = regexp.MustCompile(`^(cover|example)(\.[a-z0-9][a-z0-9-]*){1,5}$`)

type File struct {
	ID          string `json:"id"`
	ContentType string `json:"contentType"`
	ByteSize    int64  `json:"byteSize"`
}

type Catalog struct {
	Version int64           `json:"version"`
	Files   map[string]File `json:"files"`
}

type Service struct {
	DB    *gorm.DB
	Store *storage.Store
}

func (s Service) Get(ctx context.Context) (Catalog, error) {
	_, catalog, err := read(s.DB.WithContext(ctx))
	return catalog, err
}

func read(tx *gorm.DB) (platform.Setting, Catalog, error) {
	var row platform.Setting
	err := tx.First(&row, "key = ?", settingKey).Error
	if err != nil {
		return row, Catalog{}, err
	}
	catalog := Catalog{Version: row.Version, Files: make(map[string]File)}
	err = json.Unmarshal([]byte(row.Value), &catalog.Files)
	return row, catalog, err
}

func Limit(slot string) int {
	if strings.HasPrefix(slot, "example.") && strings.HasSuffix(slot, ".video") {
		return VideoLimit
	}
	return ImageLimit
}

func (s Service) Update(ctx context.Context, actor, slot string, version int64, data []byte) (Catalog, error) {
	if len(slot) > 100 || !slotPattern.MatchString(slot) || len(data) > Limit(slot) || version < 1 {
		return Catalog{}, platform.ErrInvalid
	}
	var next Catalog
	var previous File
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := platform.RequireAdmin(tx, actor); err != nil {
			return err
		}
		row, catalog, err := read(tx.Clauses(clause.Locking{Strength: "UPDATE"}))
		if err != nil {
			return err
		}
		if version != catalog.Version {
			return platform.ErrConflict
		}
		previous = catalog.Files[slot]
		next, err = s.save(ctx, tx, actor, slot, row, catalog, data)
		return err
	})
	if err == nil && previous.ID != "" {
		// Old content can only be accessed while its exact slot and ID are current.
		_ = s.Store.RemoveLocal(previous.ID)
	}
	return next, err
}

func (s Service) save(ctx context.Context, tx *gorm.DB, actor, slot string,
	row platform.Setting, catalog Catalog, data []byte,
) (next Catalog, err error) {
	if data == nil {
		delete(catalog.Files, slot)
	} else {
		if catalog.Files[slot].ID == "" && len(catalog.Files) >= 256 {
			return Catalog{}, platform.ErrInvalid
		}
		video := Limit(slot) == VideoLimit
		if !video {
			info, checkErr := storage.Inspect(data)
			if checkErr != nil || info.Width > 4096 || info.Height > 4096 {
				return Catalog{}, platform.ErrInvalid
			}
			if _, _, decodeErr := image.Decode(bytes.NewReader(data)); decodeErr != nil {
				return Catalog{}, platform.ErrInvalid
			}
		}
		object, putErr := s.Store.PutNewLocalObject(ctx, data, video)
		if putErr != nil {
			if putErr == storage.ErrInvalid {
				return Catalog{}, platform.ErrInvalid
			}
			return Catalog{}, storage.ErrUnavailable
		}
		// Delete unpublished bytes on a known failure. An uncertain commit must retain them.
		defer func() {
			if err != nil {
				_ = s.Store.RemoveLocal(object.Key)
			}
		}()
		catalog.Files[slot] = File{ID: object.Key, ByteSize: object.Size, ContentType: object.MIME}
	}
	value, err := json.Marshal(catalog.Files)
	if err != nil {
		return Catalog{}, err
	}
	row.Value, row.Version, row.UpdatedBy, row.UpdatedAt = string(value), row.Version+1, &actor, time.Now().UTC()
	if err := tx.Save(&row).Error; err != nil {
		return Catalog{}, err
	}
	audit := platform.Audit{SettingKey: row.Key, Version: row.Version, ActorID: actor, PublicValue: row.Value}
	if err := tx.Create(&audit).Error; err != nil {
		return Catalog{}, err
	}
	catalog.Version = row.Version
	return catalog, nil
}

func (s Service) Asset(ctx context.Context, slot, id string) (assets.Asset, error) {
	catalog, err := s.Get(ctx)
	if err != nil {
		return assets.Asset{}, err
	}
	file, found := catalog.Files[slot]
	if !found || file.ID != id {
		return assets.Asset{}, gorm.ErrRecordNotFound
	}
	return assets.Asset{
		ID: id, ContentType: file.ContentType, ByteSize: file.ByteSize, StorageBackend: "local", StorageKey: id,
	}, nil
}
