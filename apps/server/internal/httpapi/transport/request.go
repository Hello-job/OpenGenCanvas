package transport

import (
	"encoding/json"
	"io"
	"net/http"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
)

func Bind(c *gin.Context, v any) bool {
	return BindWithLimit(c, v, 8192)
}

func BindWithLimit(c *gin.Context, v any, limit int64) bool {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, limit)
	d := json.NewDecoder(c.Request.Body)
	d.DisallowUnknownFields()
	if err := d.Decode(v); err != nil {
		Fail(c, auth.ErrInvalid)
		return false
	}
	var extra any
	if d.Decode(&extra) != io.EOF {
		Fail(c, auth.ErrInvalid)
		return false
	}
	return true
}
