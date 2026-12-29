package mediaapi

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
)

func voiceFail(c *gin.Context, err error) {
	switch {
	case errors.Is(err, generation.ErrVoiceLimit):
		c.AbortWithStatusJSON(429, gin.H{"error": err.Error()})
	case errors.Is(err, generation.ErrVoiceInvalid):
		c.AbortWithStatusJSON(400, gin.H{"error": err.Error()})
	case errors.Is(err, generation.ErrVoiceNotFound):
		c.AbortWithStatusJSON(404, gin.H{"error": err.Error()})
	case errors.Is(err, generation.ErrVoiceConflict):
		c.AbortWithStatusJSON(409, gin.H{"error": err.Error()})
	default:
		var up *apimart.Error
		if errors.As(err, &up) {
			c.AbortWithStatusJSON(502, gin.H{"error": up.Code})
			return
		}
		shared.GenerationError(c, err)
	}
}

func registerVoices(r *gin.Engine, accounts *auth.Service, s *generation.Service) {
	csrf, authenticated, _ := shared.AccountMiddleware(accounts)
	user := func(c *gin.Context) string {
		c.Header("Cache-Control", "no-store")
		return c.MustGet("user").(auth.User).ID
	}
	r.GET("/api/v1/audio-voices", authenticated, func(c *gin.Context) {
		voices, e := s.ListVoices(c.Request.Context(), user(c), c.Query("modelId"))
		if e != nil {
			voiceFail(c, e)
			return
		}
		c.JSON(200, gin.H{"voices": voices})
	})
	r.PUT("/api/v1/audio-voices/:id/favorite", csrf, authenticated, func(c *gin.Context) {
		var in struct {
			Favorite *bool `json:"favorite"`
		}
		if !transport.BindWithLimit(c, &in, 1024) {
			return
		}
		if in.Favorite == nil {
			voiceFail(c, generation.ErrVoiceInvalid)
			return
		}
		if e := s.FavoriteVoice(c.Request.Context(), user(c), c.Param("id"), *in.Favorite); e != nil {
			voiceFail(c, e)
			return
		}
		c.Status(204)
	})
	r.PATCH("/api/v1/audio-voices/:id", csrf, authenticated, func(c *gin.Context) {
		var in struct {
			Name    string `json:"name"`
			Version int64  `json:"version"`
		}
		if !transport.BindWithLimit(c, &in, 2048) {
			return
		}
		if e := s.EditVoice(c.Request.Context(), user(c), c.Param("id"), in.Name, in.Version, false); e != nil {
			voiceFail(c, e)
			return
		}
		c.Status(204)
	})
	r.DELETE("/api/v1/audio-voices/:id", csrf, authenticated, func(c *gin.Context) {
		var in struct {
			Version int64 `json:"version"`
		}
		if !transport.BindWithLimit(c, &in, 1024) {
			return
		}
		if e := s.EditVoice(c.Request.Context(), user(c), c.Param("id"), "", in.Version, true); e != nil {
			voiceFail(c, e)
			return
		}
		c.Status(204)
	})
	r.POST("/api/v1/audio-voice-clones", csrf, authenticated, func(c *gin.Context) {
		var in generation.VoiceCloneInput
		if !transport.BindWithLimit(c, &in, 4096) {
			return
		}
		v, e := s.CloneVoice(c.Request.Context(), user(c), in)
		if e != nil {
			voiceFail(c, e)
			return
		}
		c.JSON(201, v)
	})
	r.POST("/api/v1/audio-voice-previews", csrf, authenticated, func(c *gin.Context) {
		var in generation.VoicePreviewInput
		if !transport.BindWithLimit(c, &in, 2048) {
			return
		}
		v, e := s.PreviewVoice(c.Request.Context(), user(c), in)
		if e != nil {
			voiceFail(c, e)
			return
		}
		c.JSON(201, v)
	})
	multipartCSRF, multipartAuth, _ := shared.AccountMiddleware(accounts, "multipart/form-data")
	r.POST("/api/v1/audio-voice-samples", multipartCSRF, multipartAuth, func(c *gin.Context) {
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 20*1024*1024+16384)
		if e := c.Request.ParseMultipartForm(1024 * 1024); e != nil {
			voiceFail(c, generation.ErrVoiceInvalid)
			return
		}
		defer c.Request.MultipartForm.RemoveAll()
		var in struct {
			RequestID string `json:"requestId"`
			Source    string `json:"source"`
		}
		raw := c.PostForm("input")
		d := json.NewDecoder(strings.NewReader(raw))
		d.DisallowUnknownFields()
		if len(raw) > 1024 || d.Decode(&in) != nil || d.Decode(new(any)) != io.EOF {
			voiceFail(c, generation.ErrVoiceInvalid)
			return
		}
		file, _, e := c.Request.FormFile("file")
		if e != nil {
			voiceFail(c, generation.ErrVoiceInvalid)
			return
		}
		defer file.Close()
		data, e := io.ReadAll(io.LimitReader(file, 20*1024*1024+1))
		if e != nil {
			voiceFail(c, generation.ErrVoiceInvalid)
			return
		}
		v, e := s.UploadVoiceSample(c.Request.Context(), user(c), in.RequestID, in.Source, data)
		if e != nil {
			voiceFail(c, e)
			return
		}
		c.JSON(201, v)
	})
}
