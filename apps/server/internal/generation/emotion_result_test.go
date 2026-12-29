package generation

import (
	"bytes"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"opengencanvas.local/server/internal/imagetools"
	"testing"
)

func TestFaceCompositingPreservesBackground(t *testing.T) {
	raster := func(c color.Color) []byte {
		img := image.NewRGBA(image.Rect(0, 0, 80, 60))
		draw.Draw(img, img.Bounds(), image.NewUniform(c), image.Point{}, draw.Src)
		var buf bytes.Buffer
		if e := png.Encode(&buf, img); e != nil {
			t.Fatal(e)
		}
		return buf.Bytes()
	}
	source := color.RGBA{R: 233, A: 255}
	edited := color.RGBA{G: 189, A: 255}
	faces := []imagetools.Face{{Box: []int{100, 100, 400, 400}}, {Box: []int{650, 600, 900, 950}}}
	data, e := composeFaces(raster(source), raster(edited), faces)
	if e != nil {
		t.Fatal(e)
	}
	result, e := png.Decode(bytes.NewReader(data))
	if e != nil {
		t.Fatal(e)
	}
	for p, want := range map[image.Point]color.RGBA{
		{X: 0, Y: 0}: source, {X: 40, Y: 30}: source, {X: 17, Y: 13}: edited, {X: 62, Y: 45}: edited,
	} {
		if color.RGBAModel.Convert(result.At(p.X, p.Y)) != want {
			t.Fatal(p)
		}
	}
}
