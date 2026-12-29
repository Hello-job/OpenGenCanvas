package newapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net"
	"net/http"
	"net/textproto"
	"regexp"
	"strings"

	"opengencanvas.local/server/internal/outbound"
)

type ImageResult struct {
	Usage      json.RawMessage
	Status     int
	RetryAfter string
	RequestID  string
	URL        string
	ErrorCode  string
	Rejected   bool
}

var markdownImage = regexp.MustCompile(`!\[[^\]\n]*\]\(([^[:space:]()]+)\)`)

// GenerateImage uses the non-streaming image-output dialect of Chat Completions.
func (c *Client) GenerateImage(ctx context.Context, model, prompt string) (ImageResult, error) {
	return c.postImage(ctx, "/chat/completions", map[string]any{
		"model": model, "stream": false, "modalities": []string{"text", "image"},
		"messages": []map[string]string{{"role": "user", "content": prompt}},
	}, (*ImageResult).chatImageURL)
}

// Older frozen requests omit Background and keep the original provider defaults.
type ImageOptions struct {
	Size, Quality, Background, OutputFormat string
	UseMask                                 bool
}

func (o ImageOptions) fields(model, prompt string) map[string]string {
	fields := map[string]string{"model": model, "prompt": prompt, "size": o.Size, "quality": o.Quality}
	if o.Background != "" {
		fields["background"] = o.Background
		fields["output_format"] = "png"
		if o.OutputFormat == "jpeg" && o.Background != "transparent" {
			fields["output_format"] = "jpeg"
		}
	}
	return fields
}

func (c *Client) GenerateOpenAIImage(
	ctx context.Context,
	model, prompt string,
	options ImageOptions,
) (ImageResult, error) {
	payload := map[string]any{"n": 1}
	for k, v := range options.fields(model, prompt) {
		payload[k] = v
	}
	return c.postImage(ctx, "/images/generations", payload, (*ImageResult).openAIImageURL)
}

type ImageReference struct {
	Data        []byte
	ContentType string
}

// EditOpenAIImage keeps the caller's reference order and sends only local asset bytes.
func (c *Client) EditOpenAIImage(
	ctx context.Context,
	model, prompt string,
	options ImageOptions,
	refs []ImageReference,
) (ImageResult, error) {
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	invalid := ImageResult{ErrorCode: "invalid_image_asset", Rejected: true}
	if len(refs) == 0 {
		return invalid, errors.New("missing image reference")
	}
	fields := options.fields(model, prompt)
	fields["n"] = "1"
	for k, v := range fields {
		if err := form.WriteField(k, v); err != nil {
			return invalid, err
		}
	}
	for i, ref := range refs {
		ext, ok := map[string]string{"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"}[ref.ContentType]
		if !ok || len(ref.Data) == 0 {
			return invalid, errors.New("unsupported image reference")
		}
		header := make(textproto.MIMEHeader)
		header.Set(
			"Content-Disposition",
			fmt.Sprintf(`form-data; name="image[]"; filename="reference-%d.%s"`, i+1, ext),
		)
		if options.UseMask && i == len(refs)-1 {
			if len(refs) < 2 || ref.ContentType != "image/png" {
				return invalid, errors.New("invalid image mask")
			}
			header.Set("Content-Disposition", `form-data; name="mask"; filename="mask.png"`)
		}
		header.Set("Content-Type", ref.ContentType)
		part, err := form.CreatePart(header)
		if err != nil {
			return invalid, err
		}
		if _, err = part.Write(ref.Data); err != nil {
			return invalid, err
		}
	}
	if err := form.Close(); err != nil {
		return invalid, err
	}
	return c.sendImage(ctx, "/images/edits", form.FormDataContentType(), body.Bytes(), (*ImageResult).openAIImageURL)
}

func (c *Client) postImage(ctx context.Context, path string, payload map[string]any,
	decode func(*ImageResult, []byte) (string, error),
) (ImageResult, error) {
	image := ImageResult{ErrorCode: "submission_unconfirmed"}
	raw, err := json.Marshal(payload)
	if err != nil {
		return image, err
	}
	return c.sendImage(ctx, path, "application/json", raw, decode)
}

func (c *Client) sendImage(
	ctx context.Context,
	path, contentType string,
	raw []byte,
	decode func(*ImageResult, []byte) (string, error),
) (ImageResult, error) {
	image := ImageResult{ErrorCode: "submission_unconfirmed"}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.ChatBaseURL()+path, bytes.NewReader(raw))
	if err != nil {
		return image, err
	}
	req.GetBody = nil
	req.Header.Set("Content-Type", contentType)
	c.authenticate(req)
	client := *c.http
	client.Timeout = 0
	res, err := outbound.DoRecorded(req, "submit", client.Do)
	if err != nil {
		// These errors come from URL validation or the pinned dialer before any
		// provider request can be written. Ambiguous transport failures stay held.
		for _, cause := range []error{outbound.ErrDNS, outbound.ErrBlocked, outbound.ErrFakeIP} {
			if errors.Is(err, cause) {
				image.Rejected, image.ErrorCode = true, cause.Error()
				return image, cause
			}
		}
		var networkErr net.Error
		if errors.As(err, &networkErr) && networkErr.Timeout() {
			image.ErrorCode = "upstream_request_timeout"
		}
		return image, errors.New("gateway image request unconfirmed")
	}
	defer res.Body.Close()
	image.Status = res.StatusCode
	image.RetryAfter = res.Header.Get("Retry-After")
	if id := res.Header.Get("X-Oneapi-Request-Id"); ValidRequestID(id) {
		image.RequestID = id
	}
	if res.StatusCode != http.StatusOK {
		image.ErrorCode = gatewayImageStatusCode(res.StatusCode)
		switch res.StatusCode {
		case 400, 401, 403, 404, 422, 429:
			image.Rejected = true
		}
		return image, errors.New("gateway image request failed")
	}
	image.ErrorCode = "upstream_invalid_response"
	const maxResponse = 42 << 20
	body, err := io.ReadAll(io.LimitReader(res.Body, maxResponse+1))
	if err != nil || len(body) > maxResponse {
		return image, errors.New("invalid gateway image response")
	}
	image.URL, err = decode(&image, body)
	if err != nil {
		return image, err
	}
	if !strings.HasPrefix(image.URL, "https://") && !strings.HasPrefix(image.URL, "data:image/") {
		return image, errors.New("invalid gateway image output")
	}
	image.ErrorCode = ""
	return image, nil
}

func gatewayImageStatusCode(status int) string {
	switch status {
	case http.StatusBadRequest, http.StatusUnprocessableEntity:
		return "upstream_invalid_input"
	case http.StatusUnauthorized, http.StatusForbidden:
		return "upstream_unauthorized"
	case http.StatusPaymentRequired:
		return "upstream_insufficient_balance"
	case http.StatusNotFound:
		return "upstream_endpoint_not_found"
	case http.StatusRequestTimeout, http.StatusGatewayTimeout:
		return "upstream_request_timeout"
	case http.StatusTooManyRequests:
		return "upstream_rate_limited"
	}
	if status >= 500 {
		return "upstream_service_error"
	}
	return "upstream_invalid_response"
}

func (*ImageResult) chatImageURL(body []byte) (string, error) {
	var reply struct {
		Choices []struct {
			Message struct {
				Images  []imagePart
				Content json.RawMessage
			}
		}
	}
	if json.Unmarshal(body, &reply) != nil || len(reply.Choices) != 1 {
		return "", errors.New("invalid gateway image response")
	}
	message := reply.Choices[0].Message
	parts := message.Images
	if len(parts) == 0 {
		parts = contentImages(message.Content)
	}
	if len(parts) != 1 {
		return "", errors.New("expected one gateway image")
	}
	return parts[0].ImageURL.URL, nil
}

func (im *ImageResult) openAIImageURL(body []byte) (string, error) {
	var reply struct {
		Usage        json.RawMessage `json:"usage"`
		OutputFormat string          `json:"output_format"`
		Data         []struct {
			URL    string `json:"url"`
			Base64 string `json:"b64_json"`
		}
	}
	if json.Unmarshal(body, &reply) != nil || len(reply.Data) != 1 {
		return "", errors.New("expected one OpenAI Images result")
	}
	output := reply.Data[0]
	im.Usage = imageUsage(reply.Usage)
	if output.Base64 == "" {
		return output.URL, nil
	}
	switch reply.OutputFormat {
	case "":
		reply.OutputFormat = "png"
	case "png", "jpeg", "webp":
	default:
		return "", errors.New("unknown OpenAI Images output format")
	}
	return "data:image/" + reply.OutputFormat + ";base64," + output.Base64, nil
}

type imagePart struct {
	Type     string
	ImageURL struct{ URL string } `json:"image_url"`
}

func contentImages(content json.RawMessage) []imagePart {
	var parts []imagePart
	if json.Unmarshal(content, &parts) == nil {
		var result []imagePart
		for _, p := range parts {
			if p.Type == "image_url" {
				result = append(result, p)
			}
		}
		return result
	}
	var text string
	if json.Unmarshal(content, &text) != nil {
		return nil
	}
	matches := markdownImage.FindAllStringSubmatch(text, 2)
	if len(matches) != 1 {
		return nil
	}
	var p imagePart
	p.ImageURL.URL = matches[0][1]
	return []imagePart{p}
}
