package studio

import (
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"math"
	"opengencanvas.local/server/internal/storage"
	"strings"
)

const MaxAssetBytes = 30 * 1024 * 1024

type GLBInfo struct {
	Duration   float64 `json:"duration"`
	Nodes      int     `json:"nodes"`
	Meshes     int     `json:"meshes"`
	Cameras    int     `json:"cameras"`
	Animations int     `json:"animations"`
	Triangles  int     `json:"triangles"`
}

// Parse the container and graph before archival. All payloads must be embedded;
// loading an owned model must never cause a browser to fetch a third-party URL.
func InspectGLB(data []byte) (GLBInfo, error) {
	var info GLBInfo
	if len(data) < 20 || len(data) > MaxAssetBytes || binary.LittleEndian.Uint32(data) != 0x46546c67 || binary.LittleEndian.Uint32(data[4:]) != 2 || int(binary.LittleEndian.Uint32(data[8:])) != len(data) {
		return info, ErrInvalid
	}
	var document, bin []byte
	for offset := 12; offset < len(data); {
		if offset+8 > len(data) {
			return info, ErrInvalid
		}
		size := int(binary.LittleEndian.Uint32(data[offset:]))
		kind := binary.LittleEndian.Uint32(data[offset+4:])
		offset += 8
		if size < 0 || size%4 != 0 || size > len(data)-offset {
			return info, ErrInvalid
		}
		if kind == 0x4e4f534a {
			if document != nil || offset != 20 || size > 4*1024*1024 {
				return info, ErrInvalid
			}
			document = data[offset : offset+size]
		} else if kind == 0x004e4942 {
			if bin != nil {
				return info, ErrInvalid
			}
			bin = data[offset : offset+size]
		} else {
			return info, ErrInvalid
		}
		offset += size
	}
	var g struct {
		Asset struct {
			Version string `json:"version"`
		} `json:"asset"`
		Nodes []struct {
			Translation []float64 `json:"translation"`
			Rotation    []float64 `json:"rotation"`
			Scale       []float64 `json:"scale"`
			Matrix      []float64 `json:"matrix"`
			Children    []int     `json:"children"`
			Mesh        *int      `json:"mesh"`
			Camera      *int      `json:"camera"`
		} `json:"nodes"`
		Buffers []struct {
			ByteLength int    `json:"byteLength"`
			URI        string `json:"uri"`
		} `json:"buffers"`
		BufferViews []struct {
			Buffer     int `json:"buffer"`
			ByteOffset int `json:"byteOffset"`
			ByteLength int `json:"byteLength"`
			ByteStride int `json:"byteStride"`
		} `json:"bufferViews"`
		Accessors []struct {
			Max           []float64 `json:"max"`
			BufferView    *int      `json:"bufferView"`
			ByteOffset    int       `json:"byteOffset"`
			Count         int       `json:"count"`
			Type          string    `json:"type"`
			ComponentType int       `json:"componentType"`
		} `json:"accessors"`
		Meshes []struct {
			Primitives []struct {
				Indices    *int           `json:"indices"`
				Attributes map[string]int `json:"attributes"`
				Mode       *int           `json:"mode"`
			} `json:"primitives"`
		} `json:"meshes"`
		Cameras []json.RawMessage `json:"cameras"`
		Images  []struct {
			URI        string `json:"uri"`
			MimeType   string `json:"mimeType"`
			BufferView *int   `json:"bufferView"`
		} `json:"images"`
		Animations []struct {
			Samplers []struct {
				Input  int `json:"input"`
				Output int `json:"output"`
			} `json:"samplers"`
			Channels []struct {
				Sampler int `json:"sampler"`
				Target  struct {
					Node *int   `json:"node"`
					Path string `json:"path"`
				} `json:"target"`
			} `json:"channels"`
		} `json:"animations"`
	}
	if json.Unmarshal(document, &g) != nil || g.Asset.Version != "2.0" || len(g.Nodes) == 0 || len(g.Nodes) > 5000 || len(g.Meshes) > 3000 || len(g.Accessors) > 20000 || len(g.Animations) > 128 || len(g.Cameras) > 128 || len(g.Buffers) > 1 {
		return info, ErrInvalid
	}
	var all any
	if json.Unmarshal(document, &all) != nil {
		return info, ErrInvalid
	}
	var inspect func(any) bool
	inspect = func(value any) bool {
		switch v := value.(type) {
		case map[string]any:
			for k, x := range v {
				if k == "EXT_mesh_gpu_instancing" {
					return false
				} // Bound rendered instances as well as stored geometry.
				if k == "uri" {
					s, ok := x.(string)
					if !ok || !(strings.HasPrefix(s, "data:image/png;base64,") || strings.HasPrefix(s, "data:image/jpeg;base64,") || strings.HasPrefix(s, "data:image/webp;base64,")) || len(s) > 12*1024*1024 {
						return false
					}
				}
				if !inspect(x) {
					return false
				}
			}
		case []any:
			for _, x := range v {
				if !inspect(x) {
					return false
				}
			}
		}
		return true
	}
	if !inspect(all) {
		return info, ErrInvalid
	}
	for _, b := range g.Buffers {
		if b.URI != "" || b.ByteLength < 0 || b.ByteLength > len(bin) || len(bin)-b.ByteLength > 3 {
			return info, ErrInvalid
		}
	}
	for _, v := range g.BufferViews {
		if v.Buffer != 0 || v.ByteOffset < 0 || v.ByteLength < 0 || v.ByteOffset > len(bin) || v.ByteLength > len(bin)-v.ByteOffset || v.ByteStride < 0 || v.ByteStride > 252 {
			return info, ErrInvalid
		}
	}
	for _, a := range g.Accessors {
		n := map[string]int{"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT2": 4, "MAT3": 9, "MAT4": 16}[a.Type]
		s := map[int]int{5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}[a.ComponentType]
		if a.Count < 0 || a.Count > 2000000 || n == 0 || s == 0 || a.ByteOffset < 0 {
			return info, ErrInvalid
		}
		if a.BufferView != nil {
			if *a.BufferView < 0 || *a.BufferView >= len(g.BufferViews) {
				return info, ErrInvalid
			}
			v := g.BufferViews[*a.BufferView]
			stride := max(n*s, v.ByteStride)
			if a.Count > 0 && (a.ByteOffset > v.ByteLength || (a.Count-1)*stride+n*s > v.ByteLength-a.ByteOffset) {
				return info, ErrInvalid
			}
		}
	}
	if len(g.Images) > 64 {
		return info, ErrInvalid
	}
	var pixels int64
	for _, image := range g.Images {
		var bytes []byte
		if image.URI != "" {
			_, encoded, ok := strings.Cut(image.URI, ",")
			if !ok {
				return info, ErrInvalid
			}
			var e error
			bytes, e = base64.StdEncoding.DecodeString(encoded)
			if e != nil {
				return info, ErrInvalid
			}
		} else {
			if image.BufferView == nil || *image.BufferView < 0 || *image.BufferView >= len(g.BufferViews) {
				return info, ErrInvalid
			}
			v := g.BufferViews[*image.BufferView]
			bytes = bin[v.ByteOffset : v.ByteOffset+v.ByteLength]
		}
		imageInfo, e := storage.Inspect(bytes)
		if e != nil {
			return info, ErrInvalid
		}
		pixels += int64(imageInfo.Width) * int64(imageInfo.Height)
		if imageInfo.Width > 8192 || imageInfo.Height > 8192 || pixels > 32_000_000 {
			return info, ErrInvalid
		}
		if image.MimeType != "" && image.MimeType != "image/png" && image.MimeType != "image/jpeg" && image.MimeType != "image/webp" {
			return info, ErrInvalid
		}
	}
	for _, animation := range g.Animations {
		for _, sampler := range animation.Samplers {
			if sampler.Input < 0 || sampler.Input >= len(g.Accessors) || sampler.Output < 0 || sampler.Output >= len(g.Accessors) {
				return info, ErrInvalid
			}
			a := g.Accessors[sampler.Input]
			if a.Type != "SCALAR" || a.ComponentType != 5126 {
				return info, ErrInvalid
			}
			if len(a.Max) > 0 {
				if !number(a.Max[0], 0, 600) {
					return info, ErrInvalid
				}
				info.Duration = max(info.Duration, a.Max[0])
			}
		}
		for _, channel := range animation.Channels {
			if channel.Sampler < 0 || channel.Sampler >= len(animation.Samplers) || channel.Target.Node == nil || *channel.Target.Node < 0 || *channel.Target.Node >= len(g.Nodes) {
				return info, ErrInvalid
			}
			switch channel.Target.Path {
			case "translation", "rotation", "scale", "weights":
			default:
				return info, ErrInvalid
			}
		}
	}
	meshTriangles := make([]int, len(g.Meshes))
	for meshIndex, m := range g.Meshes {
		for _, p := range m.Primitives {
			position, ok := p.Attributes["POSITION"]
			if !ok || position < 0 || position >= len(g.Accessors) {
				return info, ErrInvalid
			}
			count := g.Accessors[position].Count
			if p.Indices != nil {
				if *p.Indices < 0 || *p.Indices >= len(g.Accessors) {
					return info, ErrInvalid
				}
				count = g.Accessors[*p.Indices].Count
			}
			if p.Mode == nil || *p.Mode == 4 {
				meshTriangles[meshIndex] += count / 3
			} else if *p.Mode == 5 || *p.Mode == 6 {
				meshTriangles[meshIndex] += max(0, count-2)
			}
			for _, i := range p.Attributes {
				if i < 0 || i >= len(g.Accessors) {
					return info, ErrInvalid
				}
			}
		}
	}
	state := make([]int, len(g.Nodes))
	parents := make([]int, len(g.Nodes))
	var walk func(int, int) bool
	walk = func(i, depth int) bool {
		if i < 0 || i >= len(g.Nodes) || depth > 128 || state[i] == 1 {
			return false
		}
		if state[i] == 2 {
			return true
		}
		state[i] = 1
		n := g.Nodes[i]
		for _, values := range [][]float64{n.Translation, n.Rotation, n.Scale, n.Matrix} {
			for _, x := range values {
				if math.IsNaN(x) || math.IsInf(x, 0) || math.Abs(x) > 1e6 {
					return false
				}
			}
		}
		if n.Mesh != nil && (*n.Mesh < 0 || *n.Mesh >= len(g.Meshes)) || n.Camera != nil && (*n.Camera < 0 || *n.Camera >= len(g.Cameras)) {
			return false
		}
		if n.Mesh != nil {
			info.Triangles += meshTriangles[*n.Mesh]
			if info.Triangles > 300000 {
				return false
			}
		}
		for _, j := range n.Children {
			if j < 0 || j >= len(g.Nodes) {
				return false
			}
			parents[j]++
			if parents[j] > 1 || !walk(j, depth+1) {
				return false
			}
		}
		state[i] = 2
		return true
	}
	for i := range g.Nodes {
		if !walk(i, 0) {
			return info, ErrInvalid
		}
	}
	info.Nodes, info.Meshes, info.Cameras, info.Animations = len(g.Nodes), len(g.Meshes), len(g.Cameras), len(g.Animations)
	return info, nil
}
