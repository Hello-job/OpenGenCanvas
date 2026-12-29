package storage

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"net/url"
	"opengencanvas.local/server/internal/imagetools"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/aliyun/alibabacloud-oss-go-sdk-v2/oss"
	"github.com/aliyun/alibabacloud-oss-go-sdk-v2/oss/credentials"
	cos "github.com/tencentyun/cos-go-sdk-v5"
)

type Object struct {
	Info
	Backend   string
	Key       string
	ProfileID *string
}

func profileValue(id *string) string {
	if id == nil {
		return ""
	}
	return *id
}
func objectEndpoint(c Config) string {
	switch c.Provider {
	case "oss":
		return "https://" + c.Bucket + ".oss-" + c.Region + ".aliyuncs.com"
	case "cos":
		return "https://" + c.Bucket + ".cos." + c.Region + ".myqcloud.com"
	}
	return ""
}
func (s *Store) oss(c Config) *oss.Client {
	return oss.NewClient(oss.LoadDefaultConfig().WithRegion(c.Region).WithCredentialsProvider(credentials.NewStaticCredentialsProvider(c.AccessKeyID, c.AccessKeySecret)).WithHttpClient(s.client).WithRetryMaxAttempts(1))
}
func (s *Store) cos(c Config) *cos.Client {
	endpoint, _ := url.Parse(objectEndpoint(c))
	// Only the signer wraps the existing SSRF-safe, proxy-free transport. Copy the
	// client to retain redirect rejection and never modify the shared transport.
	client := *s.client
	client.Transport = &cos.AuthorizationTransport{SecretID: c.AccessKeyID, SecretKey: c.AccessKeySecret, Transport: s.client.Transport}
	return cos.NewClient(&cos.BaseURL{BucketURL: endpoint}, &client)
}
func (s *Store) putCloud(ctx context.Context, c Config, key, mime string, data []byte) error {
	switch c.Provider {
	case "oss":
		_, e := s.oss(c).PutObject(ctx, &oss.PutObjectRequest{Bucket: oss.Ptr(c.Bucket), Key: oss.Ptr(key), ContentType: oss.Ptr(mime), Body: bytes.NewReader(data)})
		if e != nil {
			return ErrUnavailable
		}
	case "cos":
		response, e := s.cos(c).Object.Put(ctx, key, bytes.NewReader(data), &cos.ObjectPutOptions{ObjectPutHeaderOptions: &cos.ObjectPutHeaderOptions{ContentType: mime}})
		if response != nil && response.Body != nil {
			response.Body.Close()
		}
		if e != nil {
			return ErrUnavailable
		}
	default:
		return ErrUnavailable
	}
	return nil
}
func (s *Store) PutObject(ctx context.Context, profile *string, key string, data []byte, video bool) (Object, error) {
	if !keyPattern.MatchString(key) {
		return Object{}, ErrInvalid
	}
	info, e := Inspect(data)
	if video {
		info, e = InspectVideo(data)
	}
	if e != nil {
		return Object{}, e
	}
	return s.putInspectedObject(ctx, profile, key, data, info)
}

func (s *Store) PutNewLocalObject(ctx context.Context, data []byte, video bool) (Object, error) {
	return s.PutObject(ctx, nil, profileID(), data, video)
}
func (s *Store) PutAudioObject(ctx context.Context, profile *string, key string, data []byte) (Object, error) {
	info, e := InspectAudio(data)
	if e != nil {
		return Object{}, e
	}
	return s.putInspectedObject(ctx, profile, key, data, info)
}

// The caller has fully parsed and validated these bounded document formats.
func (s *Store) PutDocumentObject(ctx context.Context, profile *string, key string, data []byte, mime string) (Object, error) {
	if len(data) == 0 || len(data) > 20*1024*1024 {
		return Object{}, ErrInvalid
	}
	switch mime {
	case "application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "text/plain", "text/markdown":
	default:
		return Object{}, ErrInvalid
	}
	return s.putInspectedObject(ctx, profile, key, data, Info{MIME: mime, Size: int64(len(data))})
}
func (s *Store) putInspectedObject(ctx context.Context, profile *string, key string, data []byte, info Info) (Object, error) {
	if !keyPattern.MatchString(key) {
		return Object{}, ErrInvalid
	}
	cfg, e := s.profile(ctx, profileValue(profile))
	if e != nil {
		return Object{}, e
	}
	if cfg.Provider == "local" {
		_, e = s.put(key, data, info)
	} else {
		key = cfg.PathPrefix + "/" + key
		call, cancel := context.WithTimeout(ctx, time.Duration(cfg.TransferTimeoutSeconds)*time.Second)
		defer cancel()
		e = s.putCloud(call, cfg, key, info.MIME, data)
	}
	if e != nil {
		return Object{}, e
	}
	return Object{Info: info, Backend: cfg.Provider, Key: key, ProfileID: profile}, nil
}

type cancelBody struct {
	io.ReadCloser
	cancel context.CancelFunc
}

func (b cancelBody) Close() error { defer b.cancel(); return b.ReadCloser.Close() }
func (s *Store) getCloud(ctx context.Context, c Config, key, byteRange, process string) (*http.Response, error) {
	switch c.Provider {
	case "oss":
		in := &oss.GetObjectRequest{Bucket: oss.Ptr(c.Bucket), Key: oss.Ptr(key)}
		if process != "" {
			in.Process = oss.Ptr(process)
		}
		if byteRange != "" {
			in.Range = oss.Ptr(byteRange)
			in.RangeBehavior = oss.Ptr("standard")
		}
		out, e := s.oss(c).GetObject(ctx, in)
		if e != nil {
			return nil, ErrUnavailable
		}
		return &http.Response{StatusCode: out.StatusCode, Header: out.Headers, Body: out.Body, ContentLength: out.ContentLength}, nil
	case "cos":
		out, e := s.cos(c).Object.Get(ctx, key, &cos.ObjectGetOptions{Range: byteRange})
		if e != nil {
			if out != nil && out.Body != nil {
				out.Body.Close()
			}
			return nil, ErrUnavailable
		}
		return out.Response, nil
	}
	return nil, ErrUnavailable
}
func (s *Store) OpenObject(ctx context.Context, profile *string, key, byteRange string) (*http.Response, error) {
	return s.openObject(ctx, profile, key, byteRange, "")
}

// OpenOSSPreview uses the immutable profile attached to the asset for signing.
func (s *Store) OpenOSSPreview(ctx context.Context, profile *string, key string, edge int) (*http.Response, error) {
	switch edge {
	case 200, 400, 800, 1600:
	default:
		return nil, ErrInvalid
	}
	return s.openObject(ctx, profile, key, "", "image/resize,l_"+strconv.Itoa(edge)+"/format,webp")
}

func (s *Store) openObject(
	ctx context.Context,
	profile *string,
	key, byteRange, process string,
) (*http.Response, error) {
	cfg, e := s.profile(ctx, profileValue(profile))
	if e != nil {
		return nil, e
	}
	if cfg.Provider == "local" || (process != "" && cfg.Provider != "oss") {
		return nil, ErrInvalid
	}
	if !strings.HasPrefix(key, cfg.PathPrefix+"/") || !keyPattern.MatchString(strings.TrimPrefix(key, cfg.PathPrefix+"/")) {
		return nil, ErrInvalid
	}
	call, cancel := context.WithTimeout(ctx, time.Duration(cfg.TransferTimeoutSeconds)*time.Second)
	out, e := s.getCloud(call, cfg, key, byteRange, process)
	if e != nil {
		cancel()
		return nil, e
	}
	if out.StatusCode != 200 && out.StatusCode != 206 {
		out.Body.Close()
		cancel()
		return nil, ErrUnavailable
	}
	out.Body = cancelBody{ReadCloser: out.Body, cancel: cancel}
	return out, nil
}
func (s *Store) ReadObject(ctx context.Context, profile *string, key string) ([]byte, error) {
	if profile == nil {
		return s.Read(key)
	}
	out, e := s.OpenObject(ctx, profile, key, "")
	if e != nil {
		return nil, e
	}
	defer out.Body.Close()
	data, e := io.ReadAll(io.LimitReader(out.Body, 30*1024*1024+1))
	if e != nil || len(data) > 30*1024*1024 {
		return nil, ErrInvalid
	}
	return data, nil
}
func (s *Store) deleteCloud(ctx context.Context, c Config, key string) error {
	switch c.Provider {
	case "oss":
		_, e := s.oss(c).DeleteObject(ctx, &oss.DeleteObjectRequest{Bucket: oss.Ptr(c.Bucket), Key: oss.Ptr(key)})
		if e != nil {
			return ErrUnavailable
		}
	case "cos":
		out, e := s.cos(c).Object.Delete(ctx, key)
		if out != nil && out.Body != nil {
			out.Body.Close()
		}
		if e != nil {
			return ErrUnavailable
		}
	default:
		return ErrUnavailable
	}
	return nil
}
func (s *Store) testProfile(ctx context.Context, id string) error {
	cfg, e := s.profile(ctx, id)
	if e != nil {
		return e
	}
	key := profileID()
	data := []byte("OpenGenCanvas storage connection test")
	if cfg.Provider == "local" {
		// Probe the configured root without using an arbitrary browser-supplied path.
		root, e := os.OpenRoot(s.root)
		if e != nil {
			return ErrTest
		}
		defer root.Close()
		file, e := root.OpenFile(key, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if e != nil {
			return ErrTest
		}
		_, writeErr := file.Write(data)
		closeErr := file.Close()
		read, readErr := root.ReadFile(key)
		deleteErr := root.Remove(key)
		if writeErr != nil || closeErr != nil || readErr != nil || deleteErr != nil || !bytes.Equal(read, data) {
			return ErrTest
		}
		return nil
	}
	key = cfg.PathPrefix + "/connection-test-" + key
	call, cancel := context.WithTimeout(ctx, time.Duration(cfg.TransferTimeoutSeconds)*time.Second)
	defer cancel()
	putErr := s.putCloud(call, cfg, key, "text/plain", data)
	var getErr error
	if putErr == nil {
		out, e := s.getCloud(call, cfg, key, "", "")
		getErr = e
		if e == nil {
			read, readErr := io.ReadAll(io.LimitReader(out.Body, 1024))
			out.Body.Close()
			if readErr != nil || !bytes.Equal(read, data) {
				getErr = ErrTest
			}
		}
	}
	// A timed-out PUT can still have created an object. Cleanup uses a fresh
	// bounded context and the same temporary key, never a generation request.
	cleanup, stop := context.WithTimeout(context.WithoutCancel(ctx), time.Duration(min(30, cfg.TransferTimeoutSeconds))*time.Second)
	defer stop()
	deleteErr := s.deleteCloud(cleanup, cfg, key)
	if putErr != nil || getErr != nil || deleteErr != nil {
		return ErrTest
	}
	return nil
}

// PutImageOutput accepts only bytes produced by the server encoder.
func (s *Store) PutImageOutput(
	ctx context.Context,
	profile *string,
	key string,
	raster []byte,
	output *imagetools.Output,
	maxBytes int64,
) (Object, error) {
	if output == nil {
		return s.PutObject(ctx, profile, key, raster, false)
	}
	if _, err := Inspect(raster); err != nil {
		return Object{}, err
	}
	data, mime, width, height, err := output.Encode(raster)
	if err != nil {
		return Object{}, err
	}
	if int64(len(data)) > maxBytes || len(data) > 30*1024*1024 {
		return Object{}, ErrInvalid
	}
	return s.putInspectedObject(
		ctx,
		profile,
		key,
		data,
		Info{MIME: mime, Width: width, Height: height, Size: int64(len(data))},
	)
}
