package toolsapi

import (
	"io"
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
)

func registerImageTemplateAdmin(r *gin.Engine, accounts *auth.Service, s *generation.Service) {
	csrf, authenticated, adminOnly := shared.AccountMiddleware(accounts)
	admin := r.Group("/api/v1/admin/image-templates", csrf, authenticated, adminOnly)
	actor := func(c *gin.Context) string { return c.MustGet("user").(auth.User).ID }
	admin.GET("", func(c *gin.Context) {
		page, err := strconv.Atoi(c.DefaultQuery("page", "0"))
		if err != nil {
			shared.GenerationError(c, generation.ErrInvalid)
			return
		}
		out, err := s.ImageTemplatesAdmin(c.Request.Context(), actor(c), c.Query("search"), c.Query("status"), page)
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, out)
	})
	admin.GET("/:id", func(c *gin.Context) {
		out, err := s.ImageTemplateAdmin(c.Request.Context(), actor(c), c.Param("id"))
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, out)
	})
	save := func(c *gin.Context) {
		var in generation.ImageTemplateSaveInput
		if !transport.BindWithLimit(c, &in, 64*1024) {
			return
		}
		out, err := s.SaveImageTemplate(c.Request.Context(), actor(c), c.Param("id"), in)
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, out)
	}
	admin.POST("", save)
	admin.PUT("/:id", save)
	admin.POST("/:id/publication", func(c *gin.Context) {
		var in generation.ImageTemplateAction
		if !transport.BindWithLimit(c, &in, 1024) {
			return
		}
		out, err := s.PublishImageTemplate(c.Request.Context(), actor(c), c.Param("id"), in)
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, out)
	})
	registerImageTemplateCovers(r, accounts, s)
}
func registerImageTemplateCovers(r *gin.Engine, accounts *auth.Service, s *generation.Service) {
	csrfUpload, authenticated, adminOnly := shared.AccountMiddleware(accounts, "multipart/form-data")
	r.POST("/api/v1/admin/image-template-covers", csrfUpload, authenticated, adminOnly, func(c *gin.Context) {
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 9*1024*1024)
		file, err := c.FormFile("file")
		if c.Request.MultipartForm != nil {
			defer c.Request.MultipartForm.RemoveAll()
		}
		if err != nil || file.Size > 8*1024*1024 {
			shared.GenerationError(c, generation.ErrInvalid)
			return
		}
		input, err := file.Open()
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		defer input.Close()
		data, err := io.ReadAll(io.LimitReader(input, 8*1024*1024+1))
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		out,
			err := s.UploadImageTemplateCover(c.Request.Context(),
			c.MustGet("user").(auth.User).ID,
			c.PostForm("requestId"),
			data)
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(201, out)
	})
	r.GET("/api/v1/tools/image-generator/template-covers/:id", authenticated, func(c *gin.Context) {
		out, err := s.ImageTemplateCover(c.Request.Context(), c.MustGet("user").(auth.User).ID, c.Param("id"))
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		shared.ServeAsset(c, s.Storage, out)
	})
}
