package generation

import (
	"bytes"
	"context"
	"image"
	"image/draw"
	"image/png"

	xdraw "golang.org/x/image/draw"
	"opengencanvas.local/server/internal/imagetools"
	"opengencanvas.local/server/internal/storage"
)

type emotionSnapshot struct {
	SourceID string            `json:"sourceId"`
	Faces    []imagetools.Face `json:"faces"`
}

func (s *Service) emotionResult(
	ctx context.Context,
	scope string,
	edit emotionSnapshot,
	result []byte,
) ([]byte, error) {
	a, e := s.frozenAsset(ctx, scope, "image", edit.SourceID)
	if e != nil {
		return nil, e
	}
	original, e := s.Storage.ReadObject(ctx, a.StorageProfileID, a.StorageKey)
	if e != nil {
		return nil, e
	}
	original, _, e = imagetools.ReferencePNG(original, a.ContentType)
	if e != nil {
		return nil, e
	}
	return composeFaces(original, result, edit.Faces)
}
func composeFaces(original, result []byte, faces []imagetools.Face) ([]byte, error) {
	if _, e := storage.Inspect(result); e != nil {
		return nil, e
	}
	src, _, e := image.Decode(bytes.NewReader(original))
	if e != nil {
		return nil, e
	}
	next, _, e := image.Decode(bytes.NewReader(result))
	if e != nil {
		return nil, e
	}
	b := src.Bounds()
	out := image.NewNRGBA(b)
	draw.Draw(out, b, src, b.Min, draw.Src)
	changed := image.NewNRGBA(b)
	xdraw.BiLinear.Scale(changed, b, next, next.Bounds(), draw.Src, nil)
	for _, face := range faces {
		box := face.Box
		if len(box) != 4 {
			return nil, storage.ErrInvalid
		}
		rect := image.Rect(box[0]*b.Dx()/1000, box[1]*b.Dy()/1000, (box[2]*b.Dx()+999)/1000, (box[3]*b.Dy()+999)/1000).
			Intersect(b)
		feather := max(1, min(rect.Dx(), rect.Dy())/12)
		mask := image.NewAlpha(rect)
		for y := rect.Min.Y; y < rect.Max.Y; y++ {
			for x := rect.Min.X; x < rect.Max.X; x++ {
				d := min(x-rect.Min.X+1, y-rect.Min.Y+1, rect.Max.X-x, rect.Max.Y-y)
				mask.Pix[mask.PixOffset(x, y)] = byte(255 * min(feather, d) / feather)
			}
		}
		draw.DrawMask(out, rect, changed, rect.Min, mask, rect.Min, draw.Over)
	}
	var data bytes.Buffer
	e = png.Encode(&data, out)
	return data.Bytes(), e
}
