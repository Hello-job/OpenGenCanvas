package mediaapi

import (
	"context"
	"io"
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/imagetools"
	"opengencanvas.local/server/internal/storage"
)

// Serializing local encodes bounds peak decoding memory. Cache only encoded bytes.
type imageThumbnails struct {
	slot  chan struct{}
	items map[string]imagetools.Thumbnail
	keys  []string
	bytes int
}

func imageAssetHandler(s *generation.Service, userID func(*gin.Context) string) gin.HandlerFunc {
	thumbnails := imageThumbnails{slot: make(chan struct{}, 1), items: make(map[string]imagetools.Thumbnail)}
	return func(c *gin.Context) {
		asset, err := s.Asset(c.Request.Context(), userID(c), c.Param("id"))
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		if c.Query("thumbnail") == "64" {
			thumbnails.serve(c, s.Storage, asset, 64)
			return
		}
		if query := c.Request.URL.Query(); query.Has("preview") && query.Get("download") != "1" {
			raw := query.Get("preview")
			switch raw {
			case "200", "400", "800", "1600":
				if asset.ContentType == "image/gif" || asset.ContentType == "image/svg+xml" {
					shared.ServeAsset(c, s.Storage, asset)
					return
				}
				edge, _ := strconv.Atoi(raw)
				thumbnails.serve(c, s.Storage, asset, edge)
			default:
				c.Status(http.StatusBadRequest)
			}
			return
		}
		shared.ServeAsset(c, s.Storage, asset)
	}
}

func (t *imageThumbnails) serve(c *gin.Context, store *storage.Store, asset assets.Asset, edge int) {
	if asset.ContentType != "image/jpeg" && asset.ContentType != "image/png" && asset.ContentType != "image/webp" {
		c.Status(http.StatusUnsupportedMediaType)
		return
	}
	c.Header("X-Content-Type-Options", "nosniff")
	c.Header("Cache-Control", "private, no-store")
	key := asset.ID + "-" + strconv.Itoa(edge)
	tag := `"preview-v1-` + key + `"`
	if edge != 64 {
		// Revalidate membership even when the browser already has this immutable variant.
		c.Header("Cache-Control", "private, no-cache")
		c.Header("ETag", tag)
		if c.GetHeader("If-None-Match") == tag {
			c.Status(http.StatusNotModified)
			return
		}
	}
	// OSS image processing accepts sources up to 20 MiB. Larger archives use the local encoder.
	if edge != 64 && asset.StorageBackend == "oss" && asset.ByteSize <= 20*1024*1024 {
		out, err := store.OpenOSSPreview(c.Request.Context(), asset.StorageProfileID, asset.StorageKey, edge)
		if err == nil {
			defer out.Body.Close()
			if out.StatusCode == 200 && out.Header.Get("Content-Type") == "image/webp" {
				c.Header("Content-Type", "image/webp")
				c.Status(200)
				_, _ = io.Copy(c.Writer, out.Body)
				return
			}
		}
		thumbnailUnavailable(c)
		return
	}
	data, err := t.load(c.Request.Context(), store, asset, key, edge)
	if err != nil {
		thumbnailUnavailable(c)
		return
	}
	c.Data(200, data.MIME, data.Data)
}

func thumbnailUnavailable(c *gin.Context) {
	c.Writer.Header().Del("ETag")
	c.Header("Cache-Control", "private, no-store")
	c.AbortWithStatusJSON(503, gin.H{"error": "image_asset_unavailable"})
}

func (t *imageThumbnails) load(
	ctx context.Context, store *storage.Store, asset assets.Asset, key string, edge int,
) (imagetools.Thumbnail, error) {
	select {
	case t.slot <- struct{}{}:
	case <-ctx.Done():
		return imagetools.Thumbnail{}, ctx.Err()
	}
	defer func() { <-t.slot }()
	if data, ok := t.items[key]; ok {
		return data, nil
	}
	raw, err := store.ReadObject(ctx, asset.StorageProfileID, asset.StorageKey)
	if err != nil {
		return imagetools.Thumbnail{}, err
	}
	data, err := imagetools.EncodeThumbnail(raw, edge)
	if err != nil {
		return imagetools.Thumbnail{}, err
	}
	for len(t.keys) >= 256 || t.bytes+len(data.Data) > 32<<20 {
		oldest := t.keys[0]
		t.bytes -= len(t.items[oldest].Data)
		delete(t.items, oldest)
		t.keys = t.keys[1:]
	}
	t.keys = append(t.keys, key)
	t.items[key] = data
	t.bytes += len(data.Data)
	return data, nil
}
