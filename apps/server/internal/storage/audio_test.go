package storage

import (
	"bytes"
	"encoding/binary"
	"os"
	"testing"
)

func TestAudioArchive(t *testing.T) {
	data, err := os.ReadFile("testdata/sample.mp3")
	if err != nil {
		t.Fatal(err)
	}
	info, err := InspectAudio(data)
	if err != nil || info.MIME != "audio/mpeg" || info.Width != 0 || info.Height != 0 || info.Size != int64(len(data)) {
		t.Fatal(info, err)
	}
	store, err := NewLocal(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	key := "92a00000-0000-4000-8000-000000000002"
	object, err := store.PutAudioObject(t.Context(), nil, key, data)
	if err != nil {
		t.Fatal(err)
	}
	archived, err := store.ReadObject(t.Context(), object.ProfileID, object.Key)
	if err != nil || !bytes.Equal(data, archived) {
		t.Fatal("audio changed", err)
	}
	for _, bad := range [][]byte{[]byte("ID3fake"), data[:20], data[:len(data)-1], append(bytes.Clone(data), 1), make([]byte, 32*1024*1024+1)} {
		if _, err := InspectAudio(bad); err == nil {
			t.Fatal("invalid MP3 accepted")
		}
	}
	if _, err := store.PutAudioObject(t.Context(), nil, "../../outside", data); err == nil {
		t.Fatal("path escape")
	}
}

func TestWAVArchive(t *testing.T) {
	wav := func(channels uint16, rate uint32) []byte {
		data := make([]byte, 44+int(channels)*32)
		copy(data, "RIFF")
		binary.LittleEndian.PutUint32(data[4:], uint32(len(data)-8))
		copy(data[8:], "WAVEfmt ")
		binary.LittleEndian.PutUint32(data[16:], 16)
		binary.LittleEndian.PutUint16(data[20:], 1)
		binary.LittleEndian.PutUint16(data[22:], channels)
		binary.LittleEndian.PutUint32(data[24:], rate)
		binary.LittleEndian.PutUint32(data[28:], rate*uint32(channels)*2)
		binary.LittleEndian.PutUint16(data[32:], channels*2)
		binary.LittleEndian.PutUint16(data[34:], 16)
		copy(data[36:], "data")
		binary.LittleEndian.PutUint32(data[40:], uint32(len(data)-44))
		return data
	}
	for _, channels := range []uint16{1, 2} {
		for _, rate := range []uint32{8000, 24000, 44100, 48000, 96000} {
			data := wav(channels, rate)
			info, err := InspectAudio(data)
			if err != nil || info.MIME != "audio/wav" || info.Size != int64(len(data)) {
				t.Fatal(info, err)
			}
		}
	}
	valid := wav(2, 48000)
	store, _ := NewLocal(t.TempDir())
	object, err := store.PutAudioObject(t.Context(), nil, "92a00000-0000-4000-8000-000000000003", valid)
	if err != nil {
		t.Fatal(err)
	}
	archived, err := store.ReadObject(t.Context(), object.ProfileID, object.Key)
	if err != nil || !bytes.Equal(valid, archived) {
		t.Fatal("WAV bytes changed", err)
	}
	// Legal metadata chunks, including odd-length chunks with a padding byte.
	metadata := append(bytes.Clone(valid[:36]), []byte{'J', 'U', 'N', 'K', 1, 0, 0, 0, 7, 0}...)
	metadata = append(metadata, valid[36:]...)
	binary.LittleEndian.PutUint32(metadata[4:], uint32(len(metadata)-8))
	if _, err := InspectAudio(metadata); err != nil {
		t.Fatal("valid metadata rejected", err)
	}
	for name, mutate := range map[string]func([]byte) []byte{
		"truncated":     func(b []byte) []byte { return b[:len(b)-1] },
		"suffix":        func(b []byte) []byte { return append(b, 0) },
		"non-WAVE":      func(b []byte) []byte { b[8] = 'X'; return b },
		"float":         func(b []byte) []byte { b[20] = 3; return b },
		"multichannel":  func(b []byte) []byte { b[22] = 6; return b },
		"bad-rate":      func(b []byte) []byte { binary.LittleEndian.PutUint32(b[24:], 7999); return b },
		"bad-byte-rate": func(b []byte) []byte { b[28]++; return b },
		"bad-alignment": func(b []byte) []byte { b[32] = 1; return b },
		"wrong-depth":   func(b []byte) []byte { b[34] = 24; return b },
		"empty-data":    func(b []byte) []byte { binary.LittleEndian.PutUint32(b[40:], 0); return b },
		"overflow":      func(b []byte) []byte { binary.LittleEndian.PutUint32(b[40:], ^uint32(0)); return b },
		"missing-data":  func(b []byte) []byte { copy(b[36:], "JUNK"); return b },
		"duplicate-format": func(b []byte) []byte {
			b = append(b, b[12:36]...)
			binary.LittleEndian.PutUint32(b[4:], uint32(len(b)-8))
			return b
		},
	} {
		t.Run(name, func(t *testing.T) {
			if _, err := InspectAudio(mutate(bytes.Clone(valid))); err == nil {
				t.Fatal("invalid WAV accepted")
			}
		})
	}
}

func TestAudioDurationUsesActualFrames(t *testing.T) {
	data, err := os.ReadFile("testdata/sample.mp3")
	if err != nil {
		t.Fatal(err)
	}
	info, err := InspectAudioDetails(data)
	if err != nil || info.DurationMS < 1900 || info.DurationMS > 2200 {
		t.Fatal("MP3 frame duration", info.DurationMS, err)
	}
	// VBR frame lengths do not stand in for time; each complete MPEG frame contributes its own samples/rate.
	header := []byte{0xff, 0xfb, 0x90, 0x00}
	frame := make([]byte, 417)
	copy(frame, header)
	stream := bytes.Repeat(frame, 384)
	info, err = InspectAudioDetails(stream)
	if err != nil || info.DurationMS != 10031 {
		t.Fatal("MPEG1 duration", info.DurationMS, err)
	}
	// Truncated final frames cannot contribute an invented valid duration.
	if _, err = InspectAudioDetails(stream[:len(stream)-1]); err == nil {
		t.Fatal("partial frame accepted")
	}
}
