package outbound

import (
	"context"
	"io"
	"net/http"
	"sync"
	"time"
)

type recordedRequestKey struct{}
type upstreamKindKey struct{}

type RequestRecord struct {
	Kind, Method, Failure string
	StatusCode            int
	StartedAt             time.Time
	DurationMS            int64
}

func WithRequestRecorder(ctx context.Context, record func(context.Context, RequestRecord)) context.Context {
	return context.WithValue(ctx, recordedRequestKey{}, record)
}

func WithRequestKind(ctx context.Context, kind string) context.Context {
	return context.WithValue(ctx, upstreamKindKey{}, kind)
}

// DoRecorded records only HTTP metadata. It never copies a URL, header or payload.
func DoRecorded(req *http.Request, kind string,
	send func(*http.Request) (*http.Response, error),
) (*http.Response, error) {
	ctx := req.Context()
	record, ok := ctx.Value(recordedRequestKey{}).(func(context.Context, RequestRecord))
	if !ok {
		return send(req)
	}
	if explicit, ok := ctx.Value(upstreamKindKey{}).(string); ok {
		kind = explicit
	}
	started := time.Now()
	entry := RequestRecord{Kind: kind, Method: req.Method, StartedAt: started.UTC()}
	complete := func(failure string) {
		entry.Failure, entry.DurationMS = failure, time.Since(started).Milliseconds()
		record(ctx, entry)
	}
	res, err := send(req)
	if res != nil {
		entry.StatusCode = res.StatusCode
	}
	switch {
	case err != nil:
		complete("transport")
	case res.Body == nil || res.Body == http.NoBody:
		complete("")
	default:
		res.Body = &recordedBody{ReadCloser: res.Body, complete: complete}
	}
	return res, err
}

type recordedBody struct {
	io.ReadCloser
	once     sync.Once
	complete func(string)
}

func (b *recordedBody) Read(p []byte) (int, error) {
	n, err := b.ReadCloser.Read(p)
	if err == io.EOF {
		b.finish("")
	} else if err != nil {
		b.finish("body")
	}
	return n, err
}

func (b *recordedBody) Close() error {
	err := b.ReadCloser.Close()
	if err != nil {
		b.finish("body")
	} else {
		b.finish("")
	}
	return err
}

func (b *recordedBody) finish(failure string) {
	b.once.Do(func() { b.complete(failure) })
}
