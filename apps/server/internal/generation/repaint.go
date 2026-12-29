package generation

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"math"
	"opengencanvas.local/server/internal/imagetools"

	xdraw "golang.org/x/image/draw"
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/storage"
)

// Frozen in the encrypted task snapshot, never read from the live node by the worker.
// Version 1 uses an inward-only feather; old tasks without this snapshot keep their output.
type repaintSnapshot struct {
	Version                     int
	SourceAssetID, InputAssetID string
	FeatherPixels               int
}

func freezeRepaint(tx *gorm.DB, user string, input canvas.RepaintInput) (*repaintSnapshot, error) {
	var source, reference Asset
	if e := tx.First(&source, "id = ? AND scope_id = ?", input.SourceAssetID, user).Error; e != nil {
		return nil, ErrInvalid
	}
	if e := tx.First(&reference, "id = ? AND scope_id = ?", input.InputAssetID, user).Error; e != nil {
		return nil, ErrInvalid
	}
	if source.Width != reference.Width || source.Height != reference.Height || reference.ContentType != "image/png" {
		return nil, ErrInvalid
	}
	return &repaintSnapshot{Version: 1, SourceAssetID: source.ID, InputAssetID: reference.ID, FeatherPixels: max(2, min(16, int(math.Round(float64(min(source.Width, source.Height))*0.005))))}, nil
}

func (s *Service) repaintResult(ctx context.Context, user string, frozen repaintSnapshot, generated []byte) ([]byte, error) {
	read := func(id string) ([]byte, error) {
		asset, e := s.frozenAsset(ctx, user, "image", id)
		if e != nil {
			return nil, e
		}
		data, err := s.Storage.ReadObject(ctx, asset.StorageProfileID, asset.StorageKey)
		if err != nil {
			return nil, err
		}
		data, _, err = imagetools.ReferencePNG(data, asset.ContentType)
		return data, err
	}
	source, e := read(frozen.SourceAssetID)
	if e != nil {
		return nil, e
	}
	reference, e := read(frozen.InputAssetID)
	if e != nil {
		return nil, e
	}
	if frozen.Version != 1 {
		return nil, storage.ErrInvalid
	}
	return composeRepaint(ctx, source, reference, generated, frozen.FeatherPixels)
}

func repaintPixel(img image.Image, x, y int) color.RGBA64 {
	if fast, ok := img.(image.RGBA64Image); ok {
		return fast.RGBA64At(x, y)
	}
	r, g, b, a := img.At(x, y).RGBA()
	return color.RGBA64{uint16(r), uint16(g), uint16(b), uint16(a)}
}

// The existing reference is source * (1-mask), encoded losslessly as PNG.
// Recover only demonstrably erased pixels: an originally transparent pixel is retained,
// since the old reference format cannot distinguish a brush there from no brush.
// Feathering NEVER expands this support, including into holes and erased brush areas.
func composeRepaint(ctx context.Context, sourceBytes, referenceBytes, generatedBytes []byte, feather int) ([]byte, error) {
	if feather < 1 || feather > 16 {
		return nil, storage.ErrInvalid
	}
	decode := func(data []byte) (image.Image, error) {
		if _, e := storage.Inspect(data); e != nil {
			return nil, storage.ErrInvalid
		}
		img, _, e := image.Decode(bytes.NewReader(data))
		if e != nil {
			return nil, storage.ErrInvalid
		}
		return img, nil
	}
	source, e := decode(sourceBytes)
	if e != nil {
		return nil, e
	}
	reference, e := decode(referenceBytes)
	if e != nil {
		return nil, e
	}
	bounds := source.Bounds()
	if bounds != reference.Bounds() {
		return nil, storage.ErrInvalid
	}
	w, h := bounds.Dx(), bounds.Dy()
	mask := make([]uint16, w*h)
	distance := make([]uint16, w*h)
	limit := uint16(feather*10 + 5)
	marked := false
	for y := 0; y < h; y++ {
		if e := ctx.Err(); e != nil {
			return nil, e
		}
		for x := 0; x < w; x++ {
			sa := uint32(repaintPixel(source, x, y).A)
			ra := uint32(repaintPixel(reference, x, y).A)
			// Browser canvas exports 8-bit alpha. Ignore sub-8-bit quantization of
			// high-depth sources, otherwise an untouched translucent region could
			// be mistaken for a very faint brush stroke across the whole image.
			if sa <= ra || sa-ra < 257 {
				continue
			}
			i := y*w + x
			mask[i] = uint16((sa - ra) * 65535 / sa)
			distance[i] = limit
			marked = true
		}
	}
	if !marked {
		return nil, storage.ErrInvalid
	}
	// Bounded chamfer distance, two linear scans and four neighbours each.
	// Image borders are not treated as unpainted: a stroke can meet the edge naturally.
	for y := 0; y < h; y++ {
		if e := ctx.Err(); e != nil {
			return nil, e
		}
		for x := 0; x < w; x++ {
			i := y*w + x
			if x > 0 {
				distance[i] = min(distance[i], distance[i-1]+10)
			}
			if y > 0 {
				distance[i] = min(distance[i], distance[i-w]+10)
				if x > 0 {
					distance[i] = min(distance[i], distance[i-w-1]+14)
				}
				if x+1 < w {
					distance[i] = min(distance[i], distance[i-w+1]+14)
				}
			}
		}
	}
	for y := h - 1; y >= 0; y-- {
		if e := ctx.Err(); e != nil {
			return nil, e
		}
		for x := w - 1; x >= 0; x-- {
			i := y*w + x
			if x+1 < w {
				distance[i] = min(distance[i], distance[i+1]+10)
			}
			if y+1 < h {
				distance[i] = min(distance[i], distance[i+w]+10)
				if x > 0 {
					distance[i] = min(distance[i], distance[i+w-1]+14)
				}
				if x+1 < w {
					distance[i] = min(distance[i], distance[i+w+1]+14)
				}
			}
		}
	}
	// Release reference pixels before allocating the generated and output images.
	reference = nil
	generated, e := decode(generatedBytes)
	if e != nil {
		return nil, e
	}
	if generated.Bounds() != bounds {
		scaled := image.NewNRGBA64(bounds)
		xdraw.BiLinear.Scale(scaled, bounds, generated, generated.Bounds(), draw.Src, nil)
		generated = scaled
	}
	var output draw.Image
	var setPixel func(int, int, color.NRGBA64)
	switch source.(type) {
	case *image.NRGBA64, *image.RGBA64, *image.Gray16:
		img := image.NewNRGBA64(bounds)
		output, setPixel = img, img.SetNRGBA64
	default:
		img := image.NewNRGBA(bounds)
		output = img
		setPixel = func(x, y int, c color.NRGBA64) {
			img.SetNRGBA(x, y, color.NRGBA{uint8(c.R >> 8), uint8(c.G >> 8), uint8(c.B >> 8), uint8(c.A >> 8)})
		}
	}
	draw.Draw(output, bounds, source, bounds.Min, draw.Src)
	for y := 0; y < h; y++ {
		if e := ctx.Err(); e != nil {
			return nil, e
		}
		for x := 0; x < w; x++ {
			i := y*w + x
			if mask[i] == 0 {
				continue
			} // Preserve source pixels exactly outside support.
			t := min(1, (float64(distance[i])-5)/float64(feather*10))
			t = t * t * (3 - 2*t) // Smoothstep has no abrupt change at either end.
			weight := uint64(math.Round(float64(mask[i]) * t))
			if weight == 0 {
				continue
			}
			sc, gc := repaintPixel(source, x, y), repaintPixel(generated, x, y)
			sr, sg, sb, sa := uint32(sc.R), uint32(sc.G), uint32(sc.B), uint32(sc.A)
			gr, gg, gb, ga := uint32(gc.R), uint32(gc.G), uint32(gc.B), uint32(gc.A)
			mix := func(a, b uint32) uint64 { return uint64(a)*(65535-weight) + uint64(b)*weight }
			alpha := mix(sa, ga)
			if alpha == 0 {
				setPixel(x, y, color.NRGBA64{})
				continue
			}
			straight := func(a, b uint32) uint16 { return uint16(min(uint64(65535), (mix(a, b)*65535+alpha/2)/alpha)) }
			setPixel(x, y, color.NRGBA64{R: straight(sr, gr), G: straight(sg, gg), B: straight(sb, gb), A: uint16((alpha + 32767) / 65535)})
		}
	}
	var result bytes.Buffer
	if e := png.Encode(&result, output); e != nil {
		return nil, e
	}
	if _, e := storage.Inspect(result.Bytes()); e != nil {
		return nil, e
	}
	return result.Bytes(), nil
}
