package canvasapi

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httputil"
	"net/url"
	"time"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
)

type roomMeta struct {
	CanvasID    string        `json:"canvasId"`
	Access      canvas.Access `json:"access"`
	SessionHash string        `json:"sessionHash"`
}

// RealtimeProxyKey derives an internal-only credential, separate from browser
// sessions and provider authentication. It is never returned in public APIs.
func RealtimeProxyKey(encryptionKey string) string {
	sum := sha256.Sum256([]byte("opengencanvas:realtime-proxy:v1:" + encryptionKey))
	return hex.EncodeToString(sum[:])
}

func RegisterRealtime(r *gin.Engine, accounts *auth.Service, s *canvas.Service, internalURL, key string) {
	target, e := url.Parse(internalURL)
	if e != nil || target.Host == "" || key == "" {
		return
	}
	proxy := httputil.NewSingleHostReverseProxy(target)
	proxy.Director = func(req *http.Request) {
		req.URL.Scheme, req.URL.Host, req.URL.Path = target.Scheme, target.Host, "/connection/websocket"
		req.URL.RawQuery = ""
		req.Host = target.Host
		req.Header.Del("Authorization")
		req.Header.Del("X-OpenGenCanvas-Realtime")
	}
	proxy.ErrorHandler = func(w http.ResponseWriter, _ *http.Request, _ error) { http.Error(w, "realtime_unavailable", 503) }
	_, authenticated, _ := shared.AccountMiddleware(accounts)
	r.GET("/api/v1/realtime/connection/websocket", authenticated, func(c *gin.Context) {
		if c.GetHeader("Origin") != accounts.PublicURL || c.GetHeader("Upgrade") != "websocket" {
			c.AbortWithStatus(403)
			return
		}
		proxy.ServeHTTP(c.Writer, c.Request)
	})
	private := r.Group("/internal/realtime", func(c *gin.Context) {
		if subtle.ConstantTimeCompare([]byte(c.GetHeader("X-OpenGenCanvas-Realtime")), []byte(key)) != 1 {
			c.AbortWithStatus(403)
			return
		}
		c.Next()
	})
	registerCursorProxy(private, accounts, s)
	deny := func(c *gin.Context) {
		c.JSON(200, gin.H{"disconnect": gin.H{"code": 4501, "reason": "canvas_access_changed"}})
	}
	decode := func(c *gin.Context, v any) bool {
		// This is a versioned upstream protocol with extensible envelope fields,
		// unlike our strict public business inputs. Only selected fields are used.
		d := json.NewDecoder(http.MaxBytesReader(c.Writer, c.Request.Body, 8192))
		if d.Decode(v) != nil || d.Decode(new(any)) != io.EOF {
			c.AbortWithStatus(400)
			return false
		}
		return true
	}
	private.POST("/connect", func(c *gin.Context) {
		var in struct {
			Data struct {
				CanvasID string `json:"canvasId"`
				canvas.Access
			} `json:"data"`
		}
		if !decode(c, &in) {
			return
		}
		raw, _ := c.Cookie(transport.SessionCookie)
		u, e := accounts.Authenticate(c.Request.Context(), raw)
		if e != nil || s.AuthorizeRoom(c.Request.Context(), u.ID, in.Data.CanvasID, in.Data.Access) != nil {
			deny(c)
			return
		}
		hash := sha256.Sum256([]byte(raw))
		meta := roomMeta{CanvasID: in.Data.CanvasID, Access: in.Data.Access, SessionHash: hex.EncodeToString(hash[:])}
		c.JSON(200, gin.H{"result": gin.H{"user": u.ID, "expire_at": time.Now().Add(15 * time.Second).Unix(), "meta": meta, "subs": gin.H{"canvas:" + meta.CanvasID: gin.H{}}}})
	})
	private.POST("/refresh", func(c *gin.Context) {
		var in struct {
			User string          `json:"user"`
			Meta json.RawMessage `json:"meta"`
		}
		if !decode(c, &in) {
			return
		}
		var meta roomMeta
		if json.Unmarshal(in.Meta, &meta) != nil || len(meta.SessionHash) != 64 {
			deny(c)
			return
		}
		var n int64
		e := accounts.DB.WithContext(c.Request.Context()).Table("sessions").Where("token_hash=? AND user_id=? AND expires_at>clock_timestamp()", meta.SessionHash, in.User).Count(&n).Error
		if e != nil || n != 1 || s.AuthorizeRoom(c.Request.Context(), in.User, meta.CanvasID, meta.Access) != nil {
			deny(c)
			return
		}
		c.JSON(200, gin.H{"result": gin.H{"expire_at": time.Now().Add(15 * time.Second).Unix()}})
	})
}
