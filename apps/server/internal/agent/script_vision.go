package agent

import (
	"context"
	"encoding/base64"
	"fmt"
	"io"
	"strconv"
	"strings"

	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/storage"
)

const scriptMediaMarker = "opengencanvas-script-media:"

func executionReferenceMedia(snap snapshot) []canvas.ScriptMediaReference {
	if snap.VideoReverse != nil {
		return snap.VideoReverse.references()
	}
	if snap.Director != nil {
		return snap.Director.Media
	}
	if snap.Script != nil {
		return snap.Script.Media
	}
	return nil
}

func scriptMediaIndex(marker string, snap snapshot) (int, int, error) {
	media := executionReferenceMedia(snap)
	if media == nil {
		return 0, 0, ErrInvalid
	}
	a, b, ok := strings.Cut(strings.TrimPrefix(marker, scriptMediaMarker), ":")
	index, e := strconv.Atoi(a)
	frame, f := strconv.Atoi(b)
	if !ok || e != nil || f != nil || index < 0 || index >= len(media) || marker != fmt.Sprintf("%s%d:%d", scriptMediaMarker, index, frame) {
		return 0, 0, ErrInvalid
	}
	ref := media[index]
	limit := 1
	if ref.Kind == "video" {
		limit = canvas.ScriptVideoFrames
	} else if ref.Kind != "image" {
		return 0, 0, ErrInvalid
	}
	if frame < 0 || frame >= limit {
		return 0, 0, ErrInvalid
	}
	return index, frame, nil
}

func (s *Service) scriptVisionPixels(ctx context.Context, run Run, snap snapshot, marker string, videos map[string][]storage.VideoFrame) (string, string, error) {
	index, frame, err := scriptMediaIndex(marker, snap)
	if err != nil {
		return "", "", err
	}
	ref := executionReferenceMedia(snap)[index]
	if ref.Kind == "image" {
		pixels, err := s.visionPixels(ctx, run.UserID, ref.AssetID)
		return pixels, "", err
	}
	if s.Media == nil || s.Media.Storage == nil {
		return "", "", ErrUnavailable
	}
	frames := videos[ref.AssetID]
	if frames == nil {
		asset, err := s.referenceVideo(ctx, run, snap, ref.AssetID)
		if err != nil {
			return "", "", err
		}
		if asset.ContentType != "video/mp4" || asset.ByteSize > 256*1024*1024 {
			return "", "", storage.ErrVideoDecode
		}
		var reader io.ReadCloser
		if asset.StorageProfileID == nil {
			reader, err = s.Media.Storage.Open(asset.StorageKey)
		} else {
			response, e := s.Media.Storage.OpenObject(ctx, asset.StorageProfileID, asset.StorageKey, "")
			err = e
			if err == nil {
				reader = response.Body
			}
		}
		if err != nil {
			return "", "", err
		}
		defer reader.Close()
		frames, err = storage.SampleVideo(ctx, reader, canvas.ScriptVideoFrames)
		if err != nil {
			return "", "", err
		}
		videos[ref.AssetID] = frames
	}
	return "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(frames[frame].JPEG), fmt.Sprintf("参考视频 %d：第%d/%d个抽样画面，时间 %.3f 秒。只参考画面，不包含音轨。", index+1, frame+1, len(frames), frames[frame].Seconds), nil
}
