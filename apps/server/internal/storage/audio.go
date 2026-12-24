package storage

import "encoding/binary"

// InspectAudio accepts complete MP3 streams or mono/stereo PCM16 RIFF/WAVE files.
// MIME headers and filename extensions are never used as evidence of the format.
type AudioInfo struct {
	Info
	DurationMS int64
}

func InspectAudio(data []byte) (Info, error) {
	info, err := InspectAudioDetails(data)
	info.Info.DurationMS = info.DurationMS
	return info.Info, err
}
func InspectAudioDetails(data []byte) (AudioInfo, error) {
	if len(data) < 8 || len(data) > 32*1024*1024 {
		return AudioInfo{}, ErrInvalid
	}
	if string(data[:4]) == "RIFF" {
		return inspectWAV(data)
	}
	size := len(data)
	if len(data) >= 10 && string(data[:3]) == "ID3" {
		n := 0
		for _, b := range data[6:10] {
			if b&128 != 0 {
				return AudioInfo{}, ErrInvalid
			}
			n = n<<7 | int(b)
		}
		n += 10
		if data[5]&16 != 0 {
			n += 10
		}
		if n > len(data) {
			return AudioInfo{}, ErrInvalid
		}
		data = data[n:]
	}
	frames := 0
	var duration float64
	for len(data) >= 4 {
		if len(data) == 128 && string(data[:3]) == "TAG" {
			data = nil
			break
		}
		h := binary.BigEndian.Uint32(data[:4])
		version, layer, rate, sample := int(h>>19&3), int(h>>17&3), int(h>>12&15), int(h>>10&3)
		if h>>21 != 0x7ff || version == 1 || layer != 1 || rate == 0 || rate == 15 || sample == 3 {
			return AudioInfo{}, ErrInvalid
		}
		rates := []int{0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320}
		samples := []int{44100, 48000, 32000}
		factor := 144000
		if version != 3 {
			rates = []int{0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160}
			factor = 72000
			for i := range samples {
				samples[i] /= 2
			}
			if version == 0 {
				for i := range samples {
					samples[i] /= 2
				}
			}
		}
		length := factor*rates[rate]/samples[sample] + int(h>>9&1)
		if length < 4 || length > len(data) {
			return AudioInfo{}, ErrInvalid
		}
		samplesPerFrame := 1152
		if version != 3 {
			samplesPerFrame = 576
		}
		duration += float64(samplesPerFrame) * 1000 / float64(samples[sample])
		data = data[length:]
		frames++
	}
	if frames < 2 || len(data) != 0 {
		return AudioInfo{}, ErrInvalid
	}
	return AudioInfo{Info: Info{MIME: "audio/mpeg", Size: int64(size)}, DurationMS: int64(duration)}, nil
}

func inspectWAV(data []byte) (AudioInfo, error) {
	if len(data) < 44 || string(data[8:12]) != "WAVE" || uint64(binary.LittleEndian.Uint32(data[4:8]))+8 != uint64(len(data)) {
		return AudioInfo{}, ErrInvalid
	}
	var alignment uint16
	var sampleRate uint32
	var duration int64
	format, samples := false, false
	for offset := 12; offset < len(data); {
		if len(data)-offset < 8 {
			return AudioInfo{}, ErrInvalid
		}
		name := string(data[offset : offset+4])
		length := uint64(binary.LittleEndian.Uint32(data[offset+4 : offset+8]))
		end := uint64(offset) + 8 + length
		if end > uint64(len(data)) || end+(length&1) > uint64(len(data)) {
			return AudioInfo{}, ErrInvalid
		}
		chunk := data[offset+8 : int(end)]
		switch name {
		case "fmt ":
			if format || samples || (length != 16 && length != 18) || binary.LittleEndian.Uint16(chunk[:2]) != 1 {
				return AudioInfo{}, ErrInvalid
			}
			channels := binary.LittleEndian.Uint16(chunk[2:4])
			rate := binary.LittleEndian.Uint32(chunk[4:8])
			alignment = binary.LittleEndian.Uint16(chunk[12:14])
			if channels < 1 || channels > 2 || rate < 8000 || rate > 96000 || alignment != channels*2 || binary.LittleEndian.Uint32(chunk[8:12]) != rate*uint32(alignment) || binary.LittleEndian.Uint16(chunk[14:16]) != 16 || (length == 18 && binary.LittleEndian.Uint16(chunk[16:18]) != 0) {
				return AudioInfo{}, ErrInvalid
			}
			sampleRate = rate
			format = true
		case "data":
			if !format || samples || length == 0 || length%uint64(alignment) != 0 {
				return AudioInfo{}, ErrInvalid
			}
			duration = int64(length) * 1000 / int64(sampleRate) / int64(alignment)
			samples = true
		}
		offset = int(end + (length & 1))
	}
	if !format || !samples {
		return AudioInfo{}, ErrInvalid
	}
	return AudioInfo{Info: Info{MIME: "audio/wav", Size: int64(len(data))}, DurationMS: duration}, nil
}
