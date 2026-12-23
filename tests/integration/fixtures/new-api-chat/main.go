// Standalone loopback supplier for the checkout sandbox's New API container.
package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"log"
	"net/http"
	"sync/atomic"
	"time"
)

func main() {
	var calls atomic.Int64
	http.HandleFunc("POST /v1/chat/completions", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Model      string
			Stream     bool
			Modalities []string
		}
		if json.NewDecoder(r.Body).Decode(&in) != nil {
			http.Error(w, "invalid request", 400)
			return
		}
		calls.Add(1)
		if in.Model == "gemini-2.5-flash-image" {
			if in.Stream {
				http.Error(w, "expected non-streaming request", 400)
				return
			}
			writeImage(w)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprint(w, "data: "+chunk+"\n\ndata: "+usage+"\n\ndata: [DONE]\n\n")
	})
	http.HandleFunc("GET /count", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, calls.Load())
	})
	server := http.Server{Addr: "127.0.0.1:18251", ReadHeaderTimeout: 5 * time.Second}
	log.Fatal(server.ListenAndServe())
}

const chunk = `{"id":"sandbox-chat","object":"chat.completion.chunk","created":1,"model":"gpt-6-astra","choices":[{"index":0,"delta":{"role":"assistant","content":"这是一条测试网关回复。"},"finish_reason":"stop"}]}`
const usage = `{"id":"sandbox-chat","object":"chat.completion.chunk","created":1,"model":"gpt-6-astra","choices":[],"usage":{"prompt_tokens":24,"completion_tokens":6,"total_tokens":30}}`

func writeImage(w http.ResponseWriter) {
	img := image.NewRGBA(image.Rect(0, 0, 128, 128))
	for y := 0; y < 128; y++ {
		for x := 0; x < 128; x++ {
			img.SetRGBA(x, y, color.RGBA{uint8(40 + x), uint8(70 + y), 160, 255})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		http.Error(w, "fixture failure", 500)
		return
	}
	content := "![image](data:image/png;base64," + base64.StdEncoding.EncodeToString(buf.Bytes()) + ")"
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"id": "sandbox-image", "object": "chat.completion",
		"created": 1, "model": "gemini-2.5-flash-image", "choices": []map[string]any{{"index": 0, "finish_reason": "stop",
			"message": map[string]string{"role": "assistant", "content": content}}}, "usage": map[string]int{
			"prompt_tokens": 20, "completion_tokens": 300, "total_tokens": 320}})
}
