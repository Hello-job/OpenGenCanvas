package storage

import (
	"bytes"
	"encoding/binary"
	"os"
	"testing"
)

func TestVideoArchive(t *testing.T) {
	data, err := os.ReadFile("testdata/sample.mp4")
	if err != nil {
		t.Fatal(err)
	}
	info, err := InspectVideo(data)
	if err != nil || info.Width != 320 || info.Height != 180 || info.MIME != "video/mp4" {
		t.Fatal(info, err)
	}
	local, err := NewLocal(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	key := "92a00000-0000-4000-8000-000000000001"
	if _, err = local.PutVideo(key, data); err != nil {
		t.Fatal(err)
	}
	archived, err := local.Read(key)
	if err != nil || !bytes.Equal(data, archived) {
		t.Fatal("video archive changed")
	}
	if _, err = local.PutVideo("../../outside", data); err == nil {
		t.Fatal("path escape")
	}
	if _, err = local.Put(key, data); err == nil {
		t.Fatal("video accepted by image archive")
	}
	malformed := bytes.Clone(data)
	binary.BigEndian.PutUint32(malformed[:4], uint32(len(data)+1))
	for _, bad := range [][]byte{[]byte("<html>not video</html>"), data[:24], data[:len(data)-1], malformed} {
		if _, err = local.PutVideo(key, bad); err == nil {
			t.Fatal("malformed MP4 accepted")
		}
	}
	archived, _ = local.Read(key)
	if !bytes.Equal(data, archived) {
		t.Fatal("invalid write destroyed valid result")
	}
}
