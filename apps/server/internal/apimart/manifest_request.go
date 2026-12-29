package apimart

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"net/url"
	"slices"
	"strings"

	"opengencanvas.local/server/internal/models"
)

const (
	ManifestFileLimit = 20 * 1024 * 1024
	ManifestBodyLimit = 40 * 1024 * 1024
)

var errManifestForm = errors.New("invalid manifest form field")

func (c *Client) requestManifest(ctx context.Context, conn models.RuntimeConnection, m models.Manifest,
	values map[string]any, response any) error {
	model, _ := values[m.ModelField].(string)
	method, path, ok := m.SubmissionEndpoint(model, values)
	if !ok {
		return &Error{Code: "upstream_invalid_input"}
	}
	headers, ok := m.SubmissionHeaders(model, values)
	if !ok {
		return &Error{Code: "upstream_invalid_input"}
	}
	if len(headers) > 0 {
		for key, value := range conn.Headers {
			headers[http.CanonicalHeaderKey(key)] = value
		}
		conn.Headers = headers
	}
	switch m.SubmitEncoding {
	case "", "json":
		if m.SubmitBody == nil {
			return c.request(ctx, conn, method, path, values, response)
		}
		return c.requestManifestJSON(ctx, conn, method, path, m.SubmissionBody(values), response)
	case "form":
		form := url.Values{}
		for name, value := range values {
			fields, err := manifestFields(value)
			if err != nil {
				return &Error{Code: "upstream_invalid_input"}
			}
			form[name] = fields
		}
		return c.requestData(ctx, conn, method, path,
			strings.NewReader(form.Encode()), "application/x-www-form-urlencoded", response)
	case "multipart":
		body, contentType, err := manifestMultipart(m, values)
		if err != nil {
			return &Error{Code: "upstream_invalid_input"}
		}
		return c.requestData(ctx, conn, method, path, body, contentType, response)
	default:
		return &Error{Code: "upstream_invalid_input"}
	}
}

func (c *Client) requestManifestJSON(ctx context.Context, conn models.RuntimeConnection, method, path string,
	values map[string]any, response any,
) error {
	if !boundedManifestBody(values, new(int)) {
		return &Error{Code: "upstream_invalid_input"}
	}
	data, err := json.Marshal(values)
	if err != nil || len(data) > ManifestBodyLimit {
		return &Error{Code: "upstream_invalid_input"}
	}
	return c.requestData(ctx, conn, method, path, bytes.NewReader(data), "application/json", response)
}

func boundedManifestBody(value any, bytes *int) bool {
	switch node := value.(type) {
	case string:
		*bytes += len(node)
	case []string:
		for _, item := range node {
			*bytes += len(item)
		}
	case []any:
		for _, item := range node {
			if !boundedManifestBody(item, bytes) {
				return false
			}
		}
	case map[string]any:
		for _, item := range node {
			if !boundedManifestBody(item, bytes) {
				return false
			}
		}
	}
	return *bytes <= ManifestBodyLimit
}

func manifestFields(value any) ([]string, error) {
	switch v := value.(type) {
	case []string:
		return v, nil
	case string, bool, float64, int, int64:
		return []string{fmt.Sprint(v)}, nil
	default:
		return nil, errManifestForm
	}
}

func manifestMultipart(m models.Manifest, values map[string]any) (*bytes.Buffer, string, error) {
	var body bytes.Buffer
	w := multipart.NewWriter(&body)
	for _, name := range slices.Sorted(maps.Keys(values)) {
		fields, err := manifestFields(values[name])
		if err != nil {
			return nil, "", err
		}
		kind := manifestMultipartKind(m, name)
		for _, field := range fields {
			if kind != "" {
				err = writeManifestPart(&body, w, name, field, kind)
			} else {
				err = w.WriteField(name, field)
			}
			if err != nil || body.Len() > ManifestBodyLimit {
				return nil, "", errManifestForm
			}
		}
	}
	if err := w.Close(); err != nil {
		return nil, "", err
	}
	return &body, w.FormDataContentType(), nil
}

func writeManifestPart(body *bytes.Buffer, w *multipart.Writer, name, value, kind string) error {
	header, encoded, ok := strings.Cut(value, ";base64,")
	mime := strings.TrimPrefix(header, "data:")
	ext := manifestFileExtension(mime, kind)
	if !ok || mime == header || ext == "" || len(encoded) == 0 ||
		len(encoded) > base64.StdEncoding.EncodedLen(ManifestFileLimit) ||
		body.Len()+base64.StdEncoding.DecodedLen(len(encoded)) > ManifestBodyLimit {
		return errManifestForm
	}
	r := base64.NewDecoder(base64.StdEncoding, strings.NewReader(encoded))
	return writeReferencePart(w, name, mime, ext, io.LimitReader(r, ManifestFileLimit))
}

func manifestFileExtension(mime, kind string) string {
	switch kind {
	case "video":
		return map[string]string{"video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov"}[mime]
	case "audio":
		return map[string]string{"audio/wav": "wav", "audio/mpeg": "mp3"}[mime]
	default:
		return map[string]string{"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"}[mime]
	}
}

func writeReferencePart(w *multipart.Writer, name, mime, ext string, r io.Reader) error {
	headers := textproto.MIMEHeader{}
	headers.Set("Content-Disposition", `form-data; name="`+name+`"; filename="reference.`+ext+`"`)
	headers.Set("Content-Type", mime)
	part, err := w.CreatePart(headers)
	if err != nil {
		return err
	}
	n, err := io.Copy(part, r)
	if n == 0 && err == nil {
		return errManifestForm
	}
	return err
}

func manifestMultipartKind(m models.Manifest, name string) string {
	switch {
	case name == m.ImagesField && m.Upload == nil:
		return "image"
	case name == m.VideosField && m.VideoUpload == nil:
		return "video"
	case name == m.AudioField && m.AudioUpload == nil:
		return "audio"
	default:
		return ""
	}
}
