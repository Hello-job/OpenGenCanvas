package imagetools

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"testing"
)

func TestCanvasPreviewKeepsAspectRatioAndAlpha(t *testing.T) {
	src := image.NewNRGBA(image.Rect(0, 0, 320, 640))
	for i := range src.Pix {
		src.Pix[i] = 128
	}
	var raw bytes.Buffer
	if err := png.Encode(&raw, src); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ edge, width, height int }{{200, 100, 200}, {400, 200, 400}, {800, 320, 640}} {
		thumb, err := EncodeThumbnail(raw.Bytes(), tc.edge)
		if err != nil {
			t.Fatal(err)
		}
		out, err := png.Decode(bytes.NewReader(thumb.Data))
		if err != nil {
			t.Fatal(err)
		}
		alpha := color.NRGBAModel.Convert(out.At(tc.width/2, tc.height/2)).(color.NRGBA).A
		if thumb.MIME != "image/png" || out.Bounds().Dx() != tc.width ||
			out.Bounds().Dy() != tc.height || alpha != 128 {
			t.Fatalf("edge %d produced %s %v, alpha %d", tc.edge, thumb.MIME, out.Bounds(), alpha)
		}
	}
}
