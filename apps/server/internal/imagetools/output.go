package imagetools

import (
	"bytes"
	"fmt"
	"image"
	"image/color"
	"image/color/palette"
	"image/draw"
	"image/gif"
	"image/png"
	"math"
	"strconv"
	"strings"

	xdraw "golang.org/x/image/draw"
)

type Output struct {
	Format string `json:"format"`
	Frames int    `json:"frames,omitempty"`
	Delay  int    `json:"durationMs,omitempty"`
}

func (o *Output) Valid() bool {
	if o == nil {
		return true
	}
	if o.Format == "svg" {
		return o.Frames == 0 && o.Delay == 0
	}
	return o.Format == "gif" && o.Frames >= 2 && o.Frames <= 16 && o.Delay >= 40 && o.Delay <= 2000 && o.Delay%10 == 0
}
func (o *Output) grid() (int, int) {
	c := int(math.Ceil(math.Sqrt(float64(o.Frames))))
	return c, (o.Frames + c - 1) / c
}
func (o *Output) instruction() string {
	if o == nil {
		return ""
	}
	if o.Format == "svg" {
		return "Create a crisp vector-style illustration with flat colors, clean outlines " +
			"and clear silhouette suited to vector tracing."
	}
	cols, rows := o.grid()
	return fmt.Sprintf(
		"Create a single animation sprite sheet, precisely %d columns by %d rows. "+
			"Draw %d successive equally sized frames, left to right and top to bottom. "+
			"Animate the described action in a continuous loop. Keep camera, subject size, "+
			"identity and background registered across tiles. No gutters, dividers, labels or captions. "+
			"Leave excess cells blank.",
		cols,
		rows,
		o.Frames,
	)
}
func (o *Output) Encode(data []byte) ([]byte, string, int, int, error) {
	if o == nil || !o.Valid() {
		return nil, "", 0, 0, ErrRecipe
	}
	src, _, e := image.Decode(bytes.NewReader(data))
	if e != nil {
		return nil, "", 0, 0, e
	}
	if o.Format == "svg" {
		b, w, h := traceImage(src)
		return b, "image/svg+xml", w, h, nil
	}
	cols, rows := o.grid()
	bounds := src.Bounds()
	w, h := bounds.Dx()/cols, bounds.Dy()/rows
	if w < 1 || h < 1 {
		return nil, "", 0, 0, ErrRecipe
	}
	factor := math.Min(1, 768/float64(max(w, h)))
	fw, fh := max(1, int(float64(w)*factor)), max(1, int(float64(h)*factor))
	animation := gif.GIF{LoopCount: 0}
	for i := 0; i < o.Frames; i++ {
		frame := image.NewPaletted(image.Rect(0, 0, fw, fh), palette.Plan9)
		start := image.Pt(bounds.Min.X+(i%cols)*bounds.Dx()/cols, bounds.Min.Y+(i/cols)*bounds.Dy()/rows)
		box := image.Rectangle{
			Min: start,
			Max: image.Pt(bounds.Min.X+(i%cols+1)*bounds.Dx()/cols, bounds.Min.Y+(i/cols+1)*bounds.Dy()/rows),
		}
		bitmap := image.NewRGBA(frame.Bounds())
		xdraw.ApproxBiLinear.Scale(bitmap, bitmap.Bounds(), src, box, draw.Src, nil)
		draw.FloydSteinberg.Draw(frame, frame.Bounds(), bitmap, image.Point{})
		animation.Image = append(animation.Image, frame)
		animation.Delay = append(animation.Delay, o.Delay/10)
	}
	var buf bytes.Buffer
	e = gif.EncodeAll(&buf, &animation)
	return buf.Bytes(), "image/gif", fw, fh, e
}

const svgTraceHeader = `<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" ` +
	`viewBox="0 0 %d %d" shape-rendering="crispEdges"`

func traceImage(src image.Image) ([]byte, int, int) {
	w, h := src.Bounds().Dx(), src.Bounds().Dy()
	scale := math.Min(1, 240/float64(max(w, h)))
	sw, sh := max(1, int(float64(w)*scale)), max(1, int(float64(h)*scale))
	raster := image.NewNRGBA(image.Rect(0, 0, sw, sh))
	xdraw.ApproxBiLinear.Scale(raster, raster.Bounds(), src, src.Bounds(), draw.Src, nil)
	var b bytes.Buffer
	fmt.Fprintf(
		&b,
		svgTraceHeader+">",
		w,
		h,
		sw,
		sh,
	)
	for y := 0; y < sh; y++ {
		for x := 0; x < sw; {
			c := vectorColor(raster.NRGBAAt(x, y))
			end := x + 1
			for end < sw && vectorColor(raster.NRGBAAt(end, y)) == c {
				end++
			}
			if c.A != 0 {
				fmt.Fprintf(
					&b,
					`<rect x="%d" y="%d" width="%d" height="1" fill="#%02x%02x%02x"/>`,
					x,
					y,
					end-x,
					c.R,
					c.G,
					c.B,
				)
			}
			x = end
		}
	}
	b.WriteString("</svg>")
	return b.Bytes(), w, h
}
func vectorColor(c color.NRGBA) color.NRGBA {
	if c.A < 128 {
		return color.NRGBA{}
	}
	return color.NRGBA{R: c.R & 248, G: c.G & 248, B: c.B & 248, A: 255}
}

// Rasterize only the rectangle grammar emitted by traceImage. No external XML resources are resolved.
func ReferencePNG(data []byte, mime string) ([]byte, string, error) {
	if mime != "image/svg+xml" && mime != "image/gif" {
		return data, mime, nil
	}
	var im image.Image
	var err error
	if mime == "image/gif" {
		im, err = gif.Decode(bytes.NewReader(data))
	} else {
		im, err = decodeTrace(data)
	}
	if err != nil {
		return nil, "", err
	}
	var b bytes.Buffer
	err = png.Encode(&b, im)
	return b.Bytes(), "image/png", err
}
func decodeTrace(data []byte) (image.Image, error) {
	raw := string(data)
	header, rest, ok := strings.Cut(raw, ">")
	if !ok {
		return nil, ErrRecipe
	}
	var w, h, sw, sh int
	_, err := fmt.Sscanf(
		header,
		svgTraceHeader,
		&w,
		&h,
		&sw,
		&sh,
	)
	if err != nil || sw < 1 || sh < 1 || sw > 240 || sh > 240 {
		return nil, ErrRecipe
	}
	out := image.NewRGBA(image.Rect(0, 0, sw, sh))
	for rest != "</svg>" {
		tag, next, found := strings.Cut(rest, "/>")
		if !found {
			return nil, ErrRecipe
		}
		var x, y, width int
		prefix, hex, found := strings.Cut(tag, ` fill="#`)
		if !found {
			return nil, ErrRecipe
		}
		_, err = fmt.Sscanf(prefix, `<rect x="%d" y="%d" width="%d" height="1"`, &x, &y, &width)
		rgb, e := strconv.ParseUint(strings.TrimSuffix(hex, `"`), 16, 24)
		if err != nil || e != nil || x < 0 || y < 0 || width <= 0 || x+width > sw || y >= sh {
			return nil, ErrRecipe
		}
		draw.Draw(
			out,
			image.Rect(x, y, x+width, y+1),
			&image.Uniform{C: color.RGBA{R: uint8(rgb >> 16), G: uint8(rgb >> 8), B: uint8(rgb), A: 255}},
			image.Point{},
			draw.Src,
		)
		rest = next
	}
	return out, nil
}
