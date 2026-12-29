package apimart

import (
	"bufio"
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"opengencanvas.local/server/internal/models"
)

const manifestStreamLimit = 64 * 1024 * 1024

type manifestStreamReply struct {
	manifest models.Manifest
	result   Task
	ended    bool
}

func (b *manifestStreamReply) read(res *http.Response) error {
	limit := &io.LimitedReader{R: res.Body, N: manifestStreamLimit + 1}
	mediaType, _, _ := mime.ParseMediaType(res.Header.Get("Content-Type"))
	var err error
	if b.manifest.StreamAudio.Framing == "sse" && mediaType == "text/event-stream" {
		err = b.readSSE(limit)
	} else if b.manifest.StreamAudio.Framing != "sse" &&
		(mediaType == "application/json" || mediaType == "application/x-ndjson" || mediaType == "application/jsonl") {
		err = b.readJSON(limit)
	} else {
		return invalidManifestStream()
	}
	if err != nil {
		return err
	}
	if limit.N == 0 || len(b.result.BinaryAudio) == 0 || b.manifest.StreamAudio.EndPath != "" && !b.ended {
		return invalidManifestStream()
	}
	b.result.Status = "completed"
	return nil
}

func invalidManifestStream() error {
	return &Error{Code: "upstream_invalid_response", Uncertain: true}
}

func (b *manifestStreamReply) readJSON(r io.Reader) error {
	dec := json.NewDecoder(r)
	dec.UseNumber()
	for range 65536 {
		var frame map[string]any
		if err := dec.Decode(&frame); errors.Is(err, io.EOF) {
			return nil
		} else if err != nil {
			return invalidManifestStream()
		}
		if err := b.appendFrame(frame); err != nil {
			return err
		}
	}
	return invalidManifestStream()
}

func (b *manifestStreamReply) readSSE(r io.Reader) error {
	scanner := bufio.NewScanner(r)
	scanner.Buffer(make([]byte, 16*1024), manifestStreamLimit)
	var data bytes.Buffer
	for scanner.Scan() {
		line := scanner.Bytes()
		switch {
		case len(line) == 0:
			if err := b.flushSSE(&data); err != nil {
				return err
			}
		case bytes.HasPrefix(line, []byte("data:")):
			data.Write(bytes.TrimPrefix(line[len("data:"):], []byte(" ")))
			data.WriteByte('\n')
		}
	}
	if scanner.Err() != nil || data.Len() != 0 {
		return invalidManifestStream()
	}
	return nil
}

func (b *manifestStreamReply) flushSSE(data *bytes.Buffer) error {
	payload := bytes.TrimSpace(data.Bytes())
	defer data.Reset()
	if len(payload) == 0 {
		return nil
	}
	if bytes.Equal(payload, []byte("[DONE]")) {
		// A configured terminal field must be present even when the transport sends [DONE].
		if b.manifest.StreamAudio.EndPath != "" && !b.ended {
			return invalidManifestStream()
		}
		b.ended = true
		return nil
	}
	var frame manifestReply
	if json.Unmarshal(payload, &frame) != nil {
		return invalidManifestStream()
	}
	value, _ := frame.value.(map[string]any)
	return b.appendFrame(value)
}

func (b *manifestStreamReply) appendFrame(frame map[string]any) error {
	if frame == nil || b.ended {
		return invalidManifestStream()
	}
	m := b.manifest
	meta := mappedMetadata(m, frame)
	if meta.ErrorCode != "" {
		return &Error{Code: meta.ErrorCode, Uncertain: true}
	}
	if meta.Bill != nil {
		b.result.Bill = meta.Bill
	}
	if raw := mappedUsage(m, frame); raw != nil {
		var err error
		raw, err = mergeStreamUsage(b.result.Usage, raw)
		if err != nil {
			return err
		}
		if len(raw) > 16*1024 {
			return invalidManifestStream()
		}
		b.result.Usage = raw
	}
	if data := readSelector(frame, m.StreamAudio.DataPath); data != nil {
		encoded, ok := data.(string)
		if !ok || !b.appendAudio(encoded) {
			return invalidManifestStream()
		}
	}
	end := mappedValue(frame, m.StreamAudio.EndPath)
	if complete, ok := readSelector(frame, m.StreamAudio.EndPath).(bool); ok {
		end = strconv.FormatBool(complete)
	}
	b.ended = slices.Contains(m.StreamAudio.EndValues, end)
	return nil
}

func (b *manifestStreamReply) appendAudio(encoded string) bool {
	if len(encoded) == 0 {
		return true
	}
	encoding := base64.StdEncoding
	if strings.ContainsAny(encoded, "-_") {
		encoding = base64.URLEncoding
	}
	if len(encoded)%4 != 0 && !strings.Contains(encoded, "=") {
		encoding = encoding.WithPadding(base64.NoPadding)
	}
	if len(encoded) > base64.StdEncoding.EncodedLen(binaryManifestLimit) ||
		encoding.DecodedLen(len(encoded)) > binaryManifestLimit-len(b.result.BinaryAudio)+2 {
		return false
	}
	audio, err := encoding.Strict().AppendDecode(b.result.BinaryAudio, []byte(encoded))
	if err != nil || len(audio) > binaryManifestLimit {
		return false
	}
	b.result.BinaryAudio = audio
	return true
}

func mergeStreamUsage(previous, raw json.RawMessage) (json.RawMessage, error) {
	// Streams can report the final counters in different frames. A repeated
	// counter replaces the prior cumulative reading, never adds to it.
	if previous != nil {
		var prev, current map[string]json.RawMessage
		if json.Unmarshal(previous, &prev) != nil || json.Unmarshal(raw, &current) != nil {
			return nil, invalidManifestStream()
		}
		for k, v := range current {
			if k == "_meters" && prev[k] != nil {
				var meters map[string]string
				if json.Unmarshal(prev[k], &meters) != nil || json.Unmarshal(v, &meters) != nil {
					return nil, invalidManifestStream()
				}
				v, _ = json.Marshal(meters)
			}
			prev[k] = v
		}
		raw, _ = json.Marshal(prev)
	}
	return raw, nil
}
