package generation

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"testing"
)

func repaintPNG(t testing.TB, img image.Image) []byte {
	t.Helper()
	var out bytes.Buffer
	if e := png.Encode(&out, img); e != nil {
		t.Fatal(e)
	}
	return out.Bytes()
}

func TestRepaintPreservesOutsideAndFeathersInside(t *testing.T) {
	bounds := image.Rect(0, 0, 64, 48)
	source, reference := image.NewNRGBA(bounds), image.NewNRGBA(bounds)
	for y := 0; y < 48; y++ {
		for x := 0; x < 64; x++ {
			source.SetNRGBA(x, y, color.NRGBA{R: uint8(x), G: uint8(y), B: 50, A: 255})
		}
	}
	// Original transparent/semitransparent pixels, including hidden RGB, must survive.
	source.SetNRGBA(0, 0, color.NRGBA{R: 70, G: 90, B: 20, A: 0})
	source.SetNRGBA(1, 1, color.NRGBA{R: 70, G: 90, B: 20, A: 100})
	draw.Draw(reference, bounds, source, image.Point{}, draw.Src)
	for y := 8; y < 40; y++ {
		for x := 8; x < 56; x++ {
			reference.SetNRGBA(x, y, color.NRGBA{})
		}
	}
	// Eraser hole and an antialiased edge.
	reference.SetNRGBA(32, 24, source.NRGBAAt(32, 24))
	edge := source.NRGBAAt(8, 20)
	edge.A = 128
	reference.SetNRGBA(8, 20, edge)
	// Entire upstream output deliberately differs, and has a different resolution.
	generated := image.NewNRGBA(image.Rect(0, 0, 128, 96))
	draw.Draw(generated, generated.Bounds(), image.NewUniform(color.NRGBA{R: 240, G: 200, B: 180, A: 255}), image.Point{}, draw.Src)
	s, r, g := repaintPNG(t, source), repaintPNG(t, reference), repaintPNG(t, generated)
	encoded, e := composeRepaint(context.Background(), s, r, g, 4)
	if e != nil {
		t.Fatal(e)
	}
	result, e := png.Decode(bytes.NewReader(encoded))
	if e != nil {
		t.Fatal(e)
	}
	if result.Bounds() != bounds {
		t.Fatal("output dimensions changed")
	}
	for y := 0; y < 48; y++ {
		for x := 0; x < 64; x++ {
			if x >= 8 && x < 56 && y >= 8 && y < 40 && !(x == 32 && y == 24) {
				continue
			}
			got := color.NRGBAModel.Convert(result.At(x, y)).(color.NRGBA)
			if got != source.NRGBAAt(x, y) {
				t.Fatalf("outside pixel changed at %d,%d: %v", x, y, got)
			}
		}
	}
	value := func(x, y int) uint8 { return color.NRGBAModel.Convert(result.At(x, y)).(color.NRGBA).R }
	if value(20, 20) != 240 {
		t.Fatal("mask interior did not use generated content")
	}
	if !(value(8, 16) > 8 && value(8, 16) < value(9, 16) && value(9, 16) < value(10, 16) && value(10, 16) < value(11, 16) && value(11, 16) < 240) {
		t.Fatal("feather is not gradual inside boundary")
	}
	if value(8, 20) >= value(8, 16) {
		t.Fatal("antialiased mask ignored")
	}
	again, e := composeRepaint(context.Background(), s, r, g, 4)
	if e != nil || !bytes.Equal(encoded, again) {
		t.Fatal("archive retry not deterministic", e)
	}
}

func TestRepaintPreserves16BitPixelsAndRejectsInvalidInput(t *testing.T) {
	source := image.NewNRGBA64(image.Rect(0, 0, 12, 12))
	draw.Draw(source, source.Bounds(), image.NewUniform(color.NRGBA64{R: 12345, G: 23456, B: 34567, A: 54321}), image.Point{}, draw.Src)
	reference := image.NewNRGBA64(source.Bounds())
	draw.Draw(reference, reference.Bounds(), source, image.Point{}, draw.Src)
	reference.SetNRGBA64(6, 6, color.NRGBA64{})
	s, r := repaintPNG(t, source), repaintPNG(t, reference)
	out, e := composeRepaint(context.Background(), s, r, s, 2)
	if e != nil {
		t.Fatal(e)
	}
	decoded, _ := png.Decode(bytes.NewReader(out))
	if color.NRGBA64Model.Convert(decoded.At(0, 0)) != source.At(0, 0) {
		t.Fatal("16 bit source quantized")
	}
	// Real browser exports quantize the reference to 8-bit even for 16-bit originals.
	quantized := image.NewNRGBA(source.Bounds())
	draw.Draw(quantized, quantized.Bounds(), source, image.Point{}, draw.Src)
	quantized.SetNRGBA(6, 6, color.NRGBA{})
	out, e = composeRepaint(context.Background(), s, repaintPNG(t, quantized), s, 2)
	if e != nil {
		t.Fatal(e)
	}
	decoded, _ = png.Decode(bytes.NewReader(out))
	if color.NRGBA64Model.Convert(decoded.At(0, 0)) != source.At(0, 0) {
		t.Fatal("browser alpha rounding changed unpainted pixels")
	}
	for _, tc := range []struct {
		s, r, g []byte
		feather int
	}{
		{s, s, s, 2}, {s, []byte("broken"), s, 2}, {s, r, []byte("broken"), 2},
		{s, repaintPNG(t, image.NewNRGBA(image.Rect(0, 0, 2, 2))), s, 2}, {s, r, s, 0},
	} {
		if _, e := composeRepaint(context.Background(), tc.s, tc.r, tc.g, tc.feather); e == nil {
			t.Fatal("invalid composition accepted")
		}
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, e := composeRepaint(ctx, s, r, s, 2); e != context.Canceled {
		t.Fatal("cancellation ignored", e)
	}
}

func BenchmarkRepaint4K(b *testing.B) {
	bounds := image.Rect(0, 0, 3840, 2160)
	source, reference := image.NewNRGBA(bounds), image.NewNRGBA(bounds)
	draw.Draw(source, bounds, image.NewUniform(color.NRGBA{R: 120, G: 90, B: 70, A: 255}), image.Point{}, draw.Src)
	draw.Draw(reference, bounds, source, image.Point{}, draw.Src)
	draw.Draw(reference, image.Rect(1400, 600, 2400, 1600), image.Transparent, image.Point{}, draw.Src)
	s, r := repaintPNG(b, source), repaintPNG(b, reference)
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, e := composeRepaint(context.Background(), s, r, s, 11); e != nil {
			b.Fatal(e)
		}
	}
}
