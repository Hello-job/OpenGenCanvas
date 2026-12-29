package studioapi

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/studio"
)

func registerDirectorImports(api *gin.RouterGroup, s *studio.Service, user func(*gin.Context) string) {
	api.GET("/director-imports", func(c *gin.Context) {
		offset, err := strconv.Atoi(c.DefaultQuery("offset", "0"))
		if err != nil {
			studioFail(c, studio.ErrInvalid)
			return
		}
		assets, err := s.DirectorImports(c.Request.Context(), user(c), c.Query("kind"), offset)
		if err != nil {
			studioFail(c, err)
			return
		}
		c.JSON(http.StatusOK, gin.H{"assets": assets})
	})
	api.POST("/director-imports", uploadDirectorImport(s, user))
}

func uploadDirectorImport(s *studio.Service, user func(*gin.Context) string) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, studio.MaxAssetBytes+8192)
		if err := c.Request.ParseMultipartForm(1024 * 1024); err != nil {
			studioFail(c, studio.ErrInvalid)
			return
		}
		defer c.Request.MultipartForm.RemoveAll()
		var in studio.DirectorImportInput
		decoder := json.NewDecoder(strings.NewReader(c.PostForm("input")))
		decoder.DisallowUnknownFields()
		if decoder.Decode(&in) != nil || decoder.Decode(new(any)) != io.EOF || !studio.ValidID(in.CanvasID) ||
			!studio.ValidID(in.NodeID) || !studio.ValidID(in.SessionID) || in.LeaseGeneration < 1 ||
			in.CanvasRevision < 0 || in.DocumentUpdatedAt == "" {
			studioFail(c, studio.ErrInvalid)
			return
		}
		file, header, err := c.Request.FormFile("file")
		if err != nil {
			studioFail(c, studio.ErrInvalid)
			return
		}
		defer file.Close()
		data, err := io.ReadAll(io.LimitReader(file, studio.MaxAssetBytes+1))
		if err != nil || len(data) > studio.MaxAssetBytes {
			studioFail(c, studio.ErrInvalid)
			return
		}
		var asset studio.Asset
		owner := user(c)
		canvases := canvas.New(s.DB)
		err = s.DB.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
			if err := canvases.PersonalContext(tx, owner, in.CanvasID); err != nil {
				return err
			}
			access := canvas.Access{SessionID: in.SessionID, Generation: in.LeaseGeneration}
			err := canvases.AuthorizeDirectorExport(tx, owner, in.CanvasID, in.NodeID,
				in.CanvasRevision, access, in.DocumentUpdatedAt)
			if err != nil {
				return err
			}
			asset, err = s.ImportDirectorModel(tx, owner, in, header.Filename, data)
			return err
		})
		if err != nil {
			if errors.Is(err, studio.ErrInvalid) || errors.Is(err, studio.ErrConflict) {
				studioFail(c, err)
			} else {
				shared.CanvasError(c, err)
			}
			return
		}
		c.JSON(http.StatusCreated, asset)
	}
}
