package httpapitest

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"testing"

	"opengencanvas.local/server/internal/studio"
)

func triangleGLB() []byte {
	doc := []byte(`{"asset":{"version":"2.0"},
"scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"mesh":0}],
"meshes":[{"primitives":[{"attributes":{"POSITION":0}}]}],"buffers":[{"byteLength":36}],
"bufferViews":[{"buffer":0,"byteOffset":0,"byteLength":36}],
"accessors":[{"bufferView":0,"componentType":5126,"count":3,"type":"VEC3","min":[0,0,0],"max":[1,1,0]}]}`)
	for len(doc)%4 != 0 {
		doc = append(doc, ' ')
	}
	out := make([]byte, 20+len(doc)+8+36)
	copy(out, "glTF")
	put := binary.LittleEndian.PutUint32
	put(out[4:], 2)
	put(out[8:], uint32(len(out)))
	put(out[12:], uint32(len(doc)))
	copy(out[16:], "JSON")
	copy(out[20:], doc)
	bin := out[20+len(doc):]
	put(bin, 36)
	copy(bin[4:], "BIN\x00")
	put(bin[8+12:], 0x3f800000)
	put(bin[8+28:], 0x3f800000)
	return out
}

func testDirectorImports(
	t *testing.T, router http.Handler, origin, token, other string, in studio.DirectorImportInput,
) {
	t.Helper()
	const path = "/api/v1/studios/director-imports"
	glb := triangleGLB()
	request := func(req *http.Request, cookie string, want int) []byte {
		t.Helper()
		req.Header.Set("Origin", origin)
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		if cookie != "" {
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: cookie})
		}
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("%s %s returned %d, want %d: %s", req.Method, req.URL.Path, out.Code, want, out.Body.String())
		}
		return out.Body.Bytes()
	}
	upload := func(input studio.DirectorImportInput, data []byte, cookie string, want int) []byte {
		t.Helper()
		var body bytes.Buffer
		form := multipart.NewWriter(&body)
		params, err := json.Marshal(input)
		if err != nil {
			t.Fatal(err)
		}
		if err = form.WriteField("input", string(params)); err != nil {
			t.Fatal(err)
		}
		part, err := form.CreateFormFile("file", "triangle.glb")
		if err != nil {
			t.Fatal(err)
		}
		if _, err = part.Write(data); err != nil {
			t.Fatal(err)
		}
		if err = form.Close(); err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest("POST", path, &body)
		req.Header.Set("Content-Type", form.FormDataContentType())
		return request(req, cookie, want)
	}
	upload(in, glb, "", 401)
	upload(in, glb, other, 404)
	invalid := in
	invalid.CanvasRevision++
	upload(invalid, glb, token, 409)
	invalid = in
	invalid.LeaseGeneration++
	upload(invalid, glb, token, 423)
	upload(in, []byte("wrong format"), token, 400)
	raw := upload(in, glb, token, 201)
	var asset, replay studio.Asset
	if err := json.Unmarshal(raw, &asset); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(upload(in, glb, token, 201), &replay); err != nil || asset.ID != replay.ID {
		t.Fatal("replayed upload changed identity", err)
	}
	invalid = in
	invalid.Kind = "character"
	upload(invalid, glb, token, 409)
	get := func(url, cookie string, want int) []byte {
		return request(httptest.NewRequest("GET", url, nil), cookie, want)
	}
	if !bytes.Equal(get(asset.URL, token, 200), glb) {
		t.Fatal("archived bytes changed")
	}
	get(asset.URL, other, 404)
	for _, c := range []struct {
		kind, cookie string
		want         int
	}{{"prop", token, 1}, {"character", token, 0}, {"prop", other, 0}} {
		var list struct {
			Assets []studio.Asset `json:"assets"`
		}
		err := json.Unmarshal(get(path+"?kind="+c.kind, c.cookie, 200), &list)
		if err != nil || len(list.Assets) != c.want {
			t.Fatal("incorrect library scope", err, len(list.Assets))
		}
	}
}
