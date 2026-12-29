package shared

import (
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/storage"
)

var singleRange = regexp.MustCompile(`^bytes=([0-9]+-[0-9]*|-[0-9]+)$`)

func ServeAsset(c *gin.Context, store *storage.Store, asset assets.Asset) {
	c.Header("Content-Type", asset.ContentType)
	c.Header("X-Content-Type-Options", "nosniff")
	c.Header("Cache-Control", "private, no-store")
	c.Header("Referrer-Policy", "no-referrer")
	if c.Query("download") == "1" {
		ext := map[string]string{"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "video/mp4": ".mp4", "audio/mpeg": ".mp3", "audio/wav": ".wav", "model/gltf-binary": ".glb"}[asset.ContentType]
		c.Header("Content-Disposition", `attachment; filename="`+asset.ID+ext+`"`)
	}
	if asset.StorageBackend == "local" {
		if asset.StorageProfileID != nil {
			c.Status(503)
			return
		}
		file, e := store.Open(asset.StorageKey)
		if e != nil {
			c.AbortWithStatusJSON(503, gin.H{"error": "image_asset_unavailable"})
			return
		}
		defer file.Close()
		stat, e := file.Stat()
		if e != nil {
			c.Status(503)
			return
		}
		http.ServeContent(c.Writer, c.Request, asset.ID, stat.ModTime(), file)
		return
	}
	if asset.StorageProfileID == nil {
		c.Status(503)
		return
	}
	byteRange := c.GetHeader("Range")
	if byteRange != "" && (!singleRange.MatchString(byteRange) || len(byteRange) > 80) {
		c.Status(416)
		return
	}
	if byteRange != "" {
		parts := strings.Split(strings.TrimPrefix(byteRange, "bytes="), "-")
		start, end := int64(0), asset.ByteSize-1
		var parseErr error
		if parts[0] == "" {
			var suffix int64
			suffix, parseErr = strconv.ParseInt(parts[1], 10, 64)
			if suffix <= 0 {
				parseErr = strconv.ErrSyntax
			}
			start = max(0, asset.ByteSize-suffix)
		} else {
			start, parseErr = strconv.ParseInt(parts[0], 10, 64)
			if parts[1] != "" && parseErr == nil {
				end, parseErr = strconv.ParseInt(parts[1], 10, 64)
			}
			end = min(end, asset.ByteSize-1)
		}
		if parseErr != nil || start >= asset.ByteSize || end < start {
			c.Header("Content-Range", "bytes */"+strconv.FormatInt(asset.ByteSize, 10))
			c.Status(416)
			return
		}
		byteRange = "bytes=" + strconv.FormatInt(start, 10) + "-" + strconv.FormatInt(end, 10)
	}
	out, e := store.OpenObject(c.Request.Context(), asset.StorageProfileID, asset.StorageKey, byteRange)
	if e != nil {
		c.AbortWithStatusJSON(503, gin.H{"error": "image_asset_unavailable"})
		return
	}
	defer out.Body.Close()
	// The asset row is authoritative. Never forward upstream authentication,
	// cookies, redirects, content disposition or other arbitrary response headers.
	if out.ContentLength < 0 || out.ContentLength > asset.ByteSize {
		c.Status(503)
		return
	}
	if out.StatusCode == 206 {
		c.Header("Content-Range", out.Header.Get("Content-Range"))
	}
	c.Header("Accept-Ranges", "bytes")
	c.Header("Content-Length", strconv.FormatInt(out.ContentLength, 10))
	c.Status(out.StatusCode)
	_, _ = io.Copy(c.Writer, io.LimitReader(out.Body, out.ContentLength))
}
