package storage

import (
	"bytes"
	"image"
	"image/png"
	"os"
	"path/filepath"
	"testing"
)

func TestLocalArchive(t *testing.T) {
	dir := t.TempDir()
	s, e := NewLocal(dir)
	if e != nil {
		t.Fatal(e)
	}
	var buf bytes.Buffer
	_ = png.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 8, 4)))
	key := "00000000-0000-4000-8000-000000000001"
	info, e := s.Put(key, buf.Bytes())
	if e != nil || info.Width != 8 || info.Height != 4 || info.MIME != "image/png" {
		t.Fatal(info, e)
	}
	data, e := s.Read(key)
	if e != nil || !bytes.Equal(data, buf.Bytes()) {
		t.Fatal("archive differs")
	}
	if _, e = s.Put(key, []byte(`<svg onload="alert(1)"/>`)); e == nil {
		t.Fatal("executable image accepted")
	}
	if _, e = s.Open("../../private"); e == nil {
		t.Fatal("traversal accepted")
	}
	outside := filepath.Join(t.TempDir(), "private")
	_ = os.WriteFile(outside, []byte("secret"), 0600)
	other := "00000000-0000-4000-8000-000000000002"
	_ = os.Symlink(outside, filepath.Join(dir, other))
	if _, e = s.Read(other); e == nil {
		t.Fatal("symlink escape allowed")
	}
	data, _ = s.Read(key)
	if !bytes.Equal(data, buf.Bytes()) {
		t.Fatal("failed write destroyed archive")
	}
}
