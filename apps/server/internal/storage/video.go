package storage

import (
	"encoding/binary"
	"math"
)

// InspectVideo accepts bounded ISO BMFF/MP4 files with an ftyp, media data and
// a video track header. It does not execute a codec or trust remote MIME headers.
func InspectVideo(data []byte) (Info, error) {
	if len(data) < 24 || len(data) > 256*1024*1024 {
		return Info{}, ErrInvalid
	}
	width, height := 0, 0
	var durationMS int64
	ftyp, mdat := false, false
	var walk func([]byte, int) bool
	walk = func(data []byte, depth int) bool {
		if depth > 3 {
			return false
		}
		for len(data) > 0 {
			if len(data) < 8 {
				return false
			}
			size := uint64(binary.BigEndian.Uint32(data[:4]))
			header := uint64(8)
			if size == 1 {
				if len(data) < 16 {
					return false
				}
				size = binary.BigEndian.Uint64(data[8:16])
				header = 16
			}
			if size == 0 {
				size = uint64(len(data))
			}
			if size < header || size > uint64(len(data)) {
				return false
			}
			kind := string(data[4:8])
			body := data[header:size]
			switch kind {
			case "ftyp":
				if depth != 0 || len(body) < 8 {
					return false
				}
				ftyp = true
			case "mdat":
				if depth == 0 && len(body) > 0 {
					mdat = true
				}
			case "moov", "trak":
				if !walk(body, depth+1) {
					return false
				}
			case "mvhd":
				durationMS = movieDurationMS(body, depth)
			case "tkhd":
				if depth != 2 || len(body) < 84 {
					return false
				}
				offset := 76
				if body[0] == 1 {
					offset = 88
				} else if body[0] != 0 {
					return false
				}
				if len(body) < offset+8 {
					return false
				}
				w := int(binary.BigEndian.Uint32(body[offset:offset+4]) >> 16)
				h := int(binary.BigEndian.Uint32(body[offset+4:offset+8]) >> 16)
				if w > 0 && h > 0 {
					width, height = w, h
				}
			}
			data = data[size:]
		}
		return true
	}
	if !walk(data, 0) || !ftyp || !mdat || width < 1 || height < 1 || width > 8192 || height > 8192 {
		return Info{}, ErrInvalid
	}
	return Info{MIME: "video/mp4", Size: int64(len(data)), Width: width, Height: height, DurationMS: durationMS}, nil
}

func movieDurationMS(body []byte, depth int) int64 {
	if depth != 1 || len(body) < 20 {
		return 0
	}
	var rate, duration uint64
	switch body[0] {
	case 0:
		rate = uint64(binary.BigEndian.Uint32(body[12:16]))
		duration = uint64(binary.BigEndian.Uint32(body[16:20]))
		if duration == math.MaxUint32 {
			return 0
		}
	case 1:
		if len(body) < 32 {
			return 0
		}
		rate = uint64(binary.BigEndian.Uint32(body[20:24]))
		duration = binary.BigEndian.Uint64(body[24:32])
	default:
		return 0
	}
	if rate == 0 || duration == math.MaxUint64 || duration/rate >= math.MaxInt64/1000 {
		return 0
	}
	return int64(duration/rate*1000 + duration%rate*1000/rate)
}
func (s *Store) PutVideo(key string, data []byte) (Info, error) {
	info, e := InspectVideo(data)
	if e != nil {
		return Info{}, e
	}
	return s.put(key, data, info)
}
