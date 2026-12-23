package apimart

import (
	"io"
	"mime"
	"net/http"
)

const binaryManifestLimit = 32 * 1024 * 1024

type manifestBinaryReply struct {
	mime  string
	audio []byte
}

func providerResponseAccept(result any) string {
	if binary, ok := result.(*manifestBinaryReply); ok {
		return binary.mime + ", application/octet-stream"
	}
	if stream, ok := result.(*manifestStreamReply); ok {
		if stream.manifest.StreamAudio.Framing == "sse" {
			return "text/event-stream"
		}
		return "application/json, application/x-ndjson, application/jsonl"
	}
	return "application/json"
}

func (b *manifestBinaryReply) read(res *http.Response) error {
	mimeType, _, _ := mime.ParseMediaType(res.Header.Get("Content-Type"))
	if mimeType == "audio/x-wav" || mimeType == "audio/wave" {
		mimeType = "audio/wav"
	}
	invalid := &Error{Code: "upstream_invalid_response", Uncertain: true}
	if mimeType != b.mime && mimeType != "application/octet-stream" {
		return invalid
	}
	audio, err := io.ReadAll(io.LimitReader(res.Body, binaryManifestLimit+1))
	if err != nil || len(audio) == 0 || len(audio) > binaryManifestLimit {
		return invalid
	}
	b.audio = audio
	return nil
}
