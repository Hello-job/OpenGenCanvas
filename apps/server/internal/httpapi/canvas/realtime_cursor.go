package canvasapi

import (
	"bytes"
	"encoding/json"
	"io"
	"math"
	"net/http"

	"github.com/gin-gonic/gin"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
)

// Cursor publications are ephemeral. The proxy stamps identity and checks the
// same live room authorization as refresh, without writing a graph or outbox.
func registerCursorProxy(private *gin.RouterGroup, accounts *auth.Service, s *canvas.Service) {
	private.POST("/publish", func(c *gin.Context) {
		var in struct {
			User    string          `json:"user"`
			Channel string          `json:"channel"`
			Meta    json.RawMessage `json:"meta"`
			Data    json.RawMessage `json:"data"`
		}
		decoder := json.NewDecoder(http.MaxBytesReader(c.Writer, c.Request.Body, 4096))
		if decoder.Decode(&in) != nil || decoder.Decode(new(any)) != io.EOF {
			c.AbortWithStatus(400)
			return
		}
		var meta roomMeta
		if json.Unmarshal(in.Meta, &meta) != nil || len(meta.SessionHash) != 64 ||
			in.Channel != "canvas:"+meta.CanvasID {
			c.JSON(200, gin.H{"error": gin.H{"code": 103, "message": "permission denied"}})
			return
		}
		var user auth.User
		result := accounts.DB.WithContext(c.Request.Context()).Table("sessions s").Select("u.*").
			Joins("JOIN users u ON u.id=s.user_id AND NOT u.disabled").
			Where("s.token_hash=? AND s.user_id=? AND s.expires_at>clock_timestamp()", meta.SessionHash, in.User).
			Scan(&user)
		if result.Error != nil || result.RowsAffected != 1 ||
			s.AuthorizeRoom(c.Request.Context(), in.User, meta.CanvasID, meta.Access) != nil {
			c.JSON(200, gin.H{"disconnect": gin.H{"code": 4501, "reason": "canvas_access_changed"}})
			return
		}
		var cursor struct {
			Type     string        `json:"type"`
			Position *canvas.Point `json:"position"`
			Sequence int64         `json:"sequence"`
		}
		data := json.NewDecoder(bytes.NewReader(in.Data))
		data.DisallowUnknownFields()
		valid := data.Decode(&cursor) == nil && cursor.Type == "cursor" && cursor.Sequence > 0
		if p := cursor.Position; p != nil {
			valid = valid && !math.IsNaN(p.X) && !math.IsNaN(p.Y) &&
				!math.IsInf(p.X, 0) && !math.IsInf(p.Y, 0) && math.Abs(p.X) <= 1e7 && math.Abs(p.Y) <= 1e7
		}
		if !valid {
			c.JSON(200, gin.H{"error": gin.H{"code": 107, "message": "invalid cursor"}})
			return
		}
		c.JSON(200, gin.H{"result": gin.H{"skip_history": true, "data": gin.H{
			"type": "cursor", "userId": user.ID, "name": user.Email,
			"sessionId": meta.Access.SessionID, "generation": meta.Access.Generation,
			"sequence": cursor.Sequence, "position": cursor.Position,
		}}})
	})
}
