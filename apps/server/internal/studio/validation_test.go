package studio

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"os"
	"testing"
)

func containerGLB(t *testing.T, doc any) []byte {
	t.Helper()
	data, e := json.Marshal(doc)
	if e != nil {
		t.Fatal(e)
	}
	for len(data)%4 != 0 {
		data = append(data, ' ')
	}
	out := make([]byte, len(data)+20)
	binary.LittleEndian.PutUint32(out, 0x46546c67)
	binary.LittleEndian.PutUint32(out[4:], 2)
	binary.LittleEndian.PutUint32(out[8:], uint32(len(out)))
	binary.LittleEndian.PutUint32(out[12:], uint32(len(data)))
	binary.LittleEndian.PutUint32(out[16:], 0x4e4f534a)
	copy(out[20:], data)
	return out
}
func TestGLBRejectsExternalPayloadsAndCycles(t *testing.T) {
	valid := map[string]any{"asset": map[string]string{"version": "2.0"}, "nodes": []any{map[string]string{"name": "group"}}}
	if _, e := InspectGLB(containerGLB(t, valid)); e != nil {
		t.Fatal(e)
	}
	for _, uri := range []string{"https://evil.test/model.bin", "//evil.test/texture.png", "file:///etc/passwd", "data:image/svg+xml;base64,PHN2Zz4="} {
		bad := map[string]any{"asset": valid["asset"], "nodes": valid["nodes"], "images": []any{map[string]string{"uri": uri}}}
		if _, e := InspectGLB(containerGLB(t, bad)); !errors.Is(e, ErrInvalid) {
			t.Fatal("unsafe URI accepted", uri)
		}
	}
	valid["nodes"] = []any{map[string]any{"children": []int{1}}, map[string]any{"children": []int{0}}}
	if _, e := InspectGLB(containerGLB(t, valid)); e == nil {
		t.Fatal("cyclic graph accepted")
	}
}
func TestDocumentRejectsCyclesAndInvalidTime(t *testing.T) {
	d := EmptyDocument()
	d.Entities = []Entity{{ID: "a", ParentID: "b", Kind: "group", Name: "A", Transform: Transform{Vec3{0, 0, 0}, Vec3{0, 0, 0}, Vec3{1, 1, 1}}, Color: "#ffffff"}, {ID: "b", ParentID: "a", Kind: "group", Name: "B", Transform: Transform{Vec3{0, 0, 0}, Vec3{0, 0, 0}, Vec3{1, 1, 1}}, Color: "#ffffff"}}
	if Validate(d) == nil {
		t.Fatal("cycle accepted")
	}
	d = EmptyDocument()
	d.Shots = []Shot{{ID: "shot", CameraID: "camera", Start: 3, End: 2}}
	if Validate(d) == nil {
		t.Fatal("invalid interval accepted")
	}
}
func TestSandboxIsolation(t *testing.T) {
	if os.Getenv("STUDIO_SANDBOX_TEST") == "" {
		t.Skip("STUDIO_SANDBOX_TEST required")
	}
	s := Sandbox{Docker: "docker", Image: "opengencanvas-scene-runtime:local"}
	image, e := s.ResolveImage(context.Background())
	if e != nil {
		t.Fatal(e)
	}
	s.Image = image
	built, e := s.Build(context.Background(), `const scene=new THREE.Scene();scene.add(new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial()));return {scene,animations:[]}`)
	if e != nil || len(built.Bytes) < 100 {
		t.Fatal("real sandbox build failed", e)
	}
	for _, source := range []string{`while(true){}`, `return {scene: new THREE.Scene()}`, `const fs = globalThis.constructor.constructor('return process')().getBuiltinModule('fs'); fs.writeFileSync('/escape','bad');return {scene: new THREE.Scene()}`} {
		if _, e = s.Build(context.Background(), source); e == nil {
			t.Fatal("invalid source accepted")
		}
	}
}
