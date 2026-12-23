package imagetools

import (
	"bytes"
	"errors"
	"image"
	"image/jpeg"
	"image/png"

	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp" // Decode archived WebP images.
)

type Thumbnail struct {
	MIME string
	Data []byte
}

// EncodeThumbnail crops 64px icons and preserves aspect ratio and transparency in larger previews.
func EncodeThumbnail(raw []byte, edge int) (Thumbnail, error) {
	cfg, _, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil || cfg.Width <= 0 || cfg.Height <= 0 || int64(cfg.Width) > 70_000_000/int64(cfg.Height) {
		return Thumbnail{}, errors.New("invalid thumbnail dimensions")
	}
	im, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return Thumbnail{}, err
	}
	b := im.Bounds()
	w, h := b.Dx(), b.Dy()
	if edge == 64 {
		size := min(w, h)
		x, y := b.Min.X+(w-size)/2, b.Min.Y+(h-size)/2
		b = image.Rect(x, y, x+size, y+size)
		w, h = edge, edge
	} else if longest := max(w, h); longest > edge {
		w, h = max(1, (w*edge+longest/2)/longest), max(1, (h*edge+longest/2)/longest)
	}
	thumb := image.NewRGBA(image.Rect(0, 0, w, h))
	draw.ApproxBiLinear.Scale(thumb, thumb.Bounds(), im, b, draw.Src, nil)
	var out bytes.Buffer
	mime := "image/jpeg"
	if edge != 64 && !thumb.Opaque() {
		mime = "image/png"
		err = png.Encode(&out, thumb)
	} else {
		err = jpeg.Encode(&out, thumb, &jpeg.Options{Quality: 78})
	}
	return Thumbnail{mime, out.Bytes()}, err
}
