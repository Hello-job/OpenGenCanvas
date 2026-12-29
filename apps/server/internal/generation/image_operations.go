package generation

import (
	"bytes"
	"context"
	"fmt"
	"image"
	"image/draw"
	"image/png"
	"math"
	"slices"

	xdraw "golang.org/x/image/draw"
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storage"
)

type imageOperationSnapshot struct {
	Input  canvas.ImageOperation
	Width  int
	Height int
}

func (s runtimeSnapshot) orderedLayers() bool {
	return s.Protocol != nil && s.Protocol.OrderedLayers && s.ImageOperation != nil &&
		(s.ImageOperation.Input.Kind == "cutout" || s.ImageOperation.Input.Kind == "layers")
}

func freezeImageOperation(tx *gorm.DB, user string, input *canvas.ImageOperation, protocol *models.MediaProtocol) (*imageOperationSnapshot, error) {
	if input == nil {
		return nil, nil
	}
	if !canvas.ImageOperationOK(input) || protocol == nil || !slices.Contains(protocol.ImageOperations, input.Kind) {
		return nil, ErrInvalid
	}
	var source Asset
	if err := tx.Where("id=? AND scope_id=?", input.SourceAssetID, user).First(&source).Error; err != nil {
		return nil, ErrInvalid
	}
	if input.Kind == "expand" {
		f := input.Frame
		if f.X+source.Width > f.Width || f.Y+source.Height > f.Height || f.Width == source.Width && f.Height == source.Height || float64(f.Width)/float64(f.Height) > 16 || float64(f.Height)/float64(f.Width) > 16 {
			return nil, ErrInvalid
		}
	} else if input.Kind == "layer-redraw" {
		if source.Width < 15 || source.Height < 15 || float64(source.Width)/float64(source.Height) > 16 || float64(source.Height)/float64(source.Width) > 16 {
			return nil, ErrInvalid
		}
	} else if int64(source.Width)*int64(source.Height) < 262144 || int64(source.Width)*int64(source.Height) > 36000000 {
		return nil, ErrInvalid
	}
	value := *input
	if input.Frame != nil {
		f := *input.Frame
		value.Frame = &f
	}
	return &imageOperationSnapshot{Input: value, Width: source.Width, Height: source.Height}, nil
}

// Prepare real alpha pixels at the requested placement; geometry is not a UI-only hint.
func prepareOperationImage(data []byte, op imageOperationSnapshot) ([]byte, error) {
	source, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, storage.ErrInvalid
	}
	if source.Bounds().Dx() != op.Width || source.Bounds().Dy() != op.Height {
		return nil, storage.ErrInvalid
	}
	if op.Input.Kind == "layer-redraw" && !transparentContent(source) {
		return nil, storage.ErrInvalid
	}
	var target image.Image = source
	if op.Input.Kind == "expand" {
		f := op.Input.Frame
		out := image.NewNRGBA64(image.Rect(0, 0, f.Width, f.Height))
		draw.Draw(out, image.Rect(f.X, f.Y, f.X+op.Width, f.Y+op.Height), source, source.Bounds().Min, draw.Src)
		target = out
	}
	var buf bytes.Buffer
	err = png.Encode(&buf, target)
	return buf.Bytes(), err
}

func operationProtocol(protocol models.MediaProtocol, params map[string]any, op *imageOperationSnapshot) (models.MediaProtocol, map[string]any) {
	if op == nil {
		return protocol, params
	}
	mappings := map[string]string{}
	for k, v := range protocol.Parameters {
		mappings[k] = v
	}
	defaults := map[string]any{}
	for k, v := range protocol.Defaults {
		defaults[k] = v
	}
	values := map[string]any{}
	for k, v := range params {
		values[k] = v
	}
	// The explicit operation geometry/size replaces the ordinary aspect-ratio field.
	delete(mappings, "ratio")
	delete(values, "ratio")
	defaults["output_format"] = "png"
	if op.Input.Kind == "cutout" || op.Input.Kind == "layers" {
		defaults["layer_decomposition"] = true
		if !protocol.OrderedLayers {
			defaults["size"] = "auto"
		}
	} else if op.Input.Kind == "layer-redraw" {
		defaults["background"] = "transparent"
		defaults["size"] = "2K"
	} else {
		f := op.Input.Frame
		scale := math.Max(1, math.Sqrt(921600/float64(f.Width*f.Height)))
		defaults["size"] = fmt.Sprintf("%dx%d", int(math.Ceil(float64(f.Width)*scale)), int(math.Ceil(float64(f.Height)*scale)))
	}
	protocol.Parameters = mappings
	protocol.Defaults = defaults
	return protocol, values
}

func operationPrompt(prompt string, op *imageOperationSnapshot) string {
	if op != nil && op.Input.Kind == "layers" {
		target := "the main objects"
		if len(op.Input.Selections) > 0 {
			target = "the objects in"
			for _, b := range op.Input.Selections {
				target += fmt.Sprintf(" <bbox>%d %d %d %d</bbox>", b[0], b[1], b[2], b[3])
			}
		}
		return fmt.Sprintf("Split %s into separate editable transparent layers, and keep the background as the base layer. %s", target, prompt)
	}
	if op == nil || op.Input.Kind != "expand" {
		return prompt
	}
	f := op.Input.Frame
	return fmt.Sprintf("Extend the image naturally into all transparent areas. Keep the existing image in its exact position and preserve its content. The source occupies <bbox>%d %d %d %d</bbox> on the final frame. %s", f.X*1000/f.Width, f.Y*1000/f.Height, (f.X+op.Width)*1000/f.Width, (f.Y+op.Height)*1000/f.Height, prompt)
}

func (s *Service) expandResult(ctx context.Context, user string, op imageOperationSnapshot, generated []byte) ([]byte, error) {
	source, err := s.frozenAsset(ctx, user, "image", op.Input.SourceAssetID)
	if err != nil {
		return nil, err
	}
	raw, err := s.Storage.ReadObject(ctx, source.StorageProfileID, source.StorageKey)
	if err != nil {
		return nil, err
	}
	return composeExpand(raw, generated, op)
}

func composeExpand(raw, generated []byte, op imageOperationSnapshot) ([]byte, error) {
	original, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, storage.ErrInvalid
	}
	if _, err := storage.Inspect(generated); err != nil {
		return nil, err
	}
	background, _, err := image.Decode(bytes.NewReader(generated))
	if err != nil {
		return nil, storage.ErrInvalid
	}
	f := op.Input.Frame
	out := image.NewNRGBA64(image.Rect(0, 0, f.Width, f.Height))
	xdraw.CatmullRom.Scale(out, out.Bounds(), background, background.Bounds(), draw.Src, nil)
	draw.Draw(out, image.Rect(f.X, f.Y, f.X+op.Width, f.Y+op.Height), original, original.Bounds().Min, draw.Src)
	var result bytes.Buffer
	err = png.Encode(&result, out)
	return result.Bytes(), err
}

func transparentContent(decoded image.Image) bool {
	transparent, visible := false, false
	for y := decoded.Bounds().Min.Y; y < decoded.Bounds().Max.Y; y++ {
		for x := decoded.Bounds().Min.X; x < decoded.Bounds().Max.X; x++ {
			_, _, _, a := decoded.At(x, y).RGBA()
			transparent = transparent || a < 65535
			visible = visible || a > 0
			if transparent && visible {
				return true
			}
		}
	}
	return false
}
