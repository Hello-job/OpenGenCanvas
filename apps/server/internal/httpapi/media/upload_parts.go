package mediaapi

import (
	"bytes"
	"io"
	"os"
	"strconv"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"opengencanvas.local/server/internal/assets"
)

// Parts are private to the authenticated account and the exact lease/request.
// Only UploadMedia can publish the result after the normal canvas and MIME checks.
const chunkSize = 4 << 20

type partStream struct {
	file          *os.File
	total, offset int
	metadata      string
	expiry        *time.Timer
}
type partKey struct{ actor, request string }
type uploadParts struct {
	sync.Mutex
	streams map[partKey]*partStream
}

func (p *uploadParts) drop(key partKey) {
	stream := p.streams[key]
	if stream == nil {
		return
	}
	stream.expiry.Stop()
	stream.file.Close()
	os.Remove(stream.file.Name())
	delete(p.streams, key)
}
func (p *uploadParts) appendPart(
	c *gin.Context, actor string, in assets.MediaUploadInput, raw string, part []byte) ([]byte, bool) {
	total, e := strconv.Atoi(c.PostForm("total"))
	offset, e2 := strconv.Atoi(c.PostForm("offset"))
	if e != nil || e2 != nil || total <= chunkSize || total > 256<<20 ||
		offset < 0 || offset >= total || offset%chunkSize != 0 ||
		len(part) != min(chunkSize, total-offset) ||
		in.Kind != "video" || in.Purpose != "upload" ||
		len(in.RequestID) != 36 || len(in.CanvasID) != 36 {
		c.AbortWithStatusJSON(400, gin.H{"error": "invalid_media_asset"})
		return nil, false
	}
	key := partKey{actor, in.RequestID}
	p.Lock()
	defer p.Unlock()
	stream := p.streams[key]
	if stream == nil {
		stream = p.beginPart(c, key, raw, total, offset)
		if stream == nil {
			return nil, false
		}
	}
	if stream.total != total || stream.metadata != raw {
		c.JSON(409, gin.H{"error": "media_upload_conflict"})
		return nil, false
	}
	if stream.expiry != nil {
		stream.expiry.Stop()
	}
	var timer *time.Timer
	timer = time.AfterFunc(30*time.Minute, func() {
		p.Lock()
		defer p.Unlock()
		if p.streams[key] == stream && stream.expiry == timer {
			p.drop(key)
		}
	})
	stream.expiry = timer
	if offset < stream.offset {
		received := make([]byte, len(part))
		if _, err := stream.file.ReadAt(received, int64(offset)); err != nil || !bytes.Equal(part, received) {
			c.JSON(409, gin.H{"error": "media_upload_conflict"})
			return nil, false
		}
	} else if offset == stream.offset {
		if _, err := stream.file.WriteAt(part, int64(offset)); err != nil {
			p.drop(key)
			c.JSON(503, gin.H{"error": "storage_unavailable"})
			return nil, false
		}
		stream.offset += len(part)
	} else {
		c.JSON(409, gin.H{"nextOffset": stream.offset})
		return nil, false
	}
	if stream.offset < total {
		c.JSON(202, gin.H{"nextOffset": stream.offset})
		return nil, false
	}
	delete(p.streams, key)
	stream.expiry.Stop()
	p.Unlock()
	data, err := io.ReadAll(io.NewSectionReader(stream.file, 0, int64(total)))
	stream.file.Close()
	os.Remove(stream.file.Name())
	p.Lock()
	if err != nil || len(data) != total {
		c.JSON(503, gin.H{"error": "storage_unavailable"})
		return nil, false
	}
	return data, true
}

// beginPart runs with the upload lock held so a request cannot exceed either quota.
func (p *uploadParts) beginPart(c *gin.Context, key partKey, raw string, total, offset int) *partStream {
	if offset != 0 {
		c.JSON(409, gin.H{"nextOffset": 0})
		return nil
	}
	own := 0
	for k := range p.streams {
		if k.actor == key.actor {
			own++
		}
	}
	if own >= 2 || len(p.streams) >= 12 {
		c.JSON(429, gin.H{"error": "too_many_uploads"})
		return nil
	}
	f, err := os.CreateTemp("", "opengencanvas-video-*")
	if err != nil {
		c.JSON(503, gin.H{"error": "storage_unavailable"})
		return nil
	}
	stream := &partStream{file: f, metadata: raw, total: total}
	p.streams[key] = stream
	return stream
}
