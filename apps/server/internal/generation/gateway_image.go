package generation

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"image"
	"image/draw"
	"image/png"
	"strings"
	"time"

	"github.com/riverqueue/river"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/newapi"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/storage"
)

func (s *Service) submitGatewayImage(
	ctx, call context.Context,
	task Task,
	saved runtimeSnapshot,
	policy platform.Policy,
	params map[string]any,
	inputIDs []string,
) error {
	client, err := s.Gateway.BoundWithTransport(saved.BaseURL, saved.APIKey, saved.Headers, s.Upstream.HTTP)
	if err != nil ||
		task.Kind != "image" || task.UpstreamModel == "" {
		return s.finish(ctx, task.ID, "failed", "model_gateway_unavailable")
	}
	if len(inputIDs) > 0 &&
		(saved.Protocol == nil || !saved.Protocol.OpenAIImage || len(inputIDs) > saved.Protocol.MaxImages) {
		return s.finish(ctx, task.ID, "failed", "invalid_image_generation")
	}
	refs := make([]newapi.ImageReference, 0, len(inputIDs))
	total := 0
	for _, id := range inputIDs {
		data, mime, code := s.referencePixels(ctx, task, id)
		if code != "" {
			return s.finish(ctx, task.ID, "failed", code)
		}
		total += len(data)
		if total > 30<<20 {
			return s.finish(ctx, task.ID, "failed", "invalid_image_asset")
		}
		refs = append(refs, newapi.ImageReference{Data: data, ContentType: mime})
	}
	if err := s.markBilling(ctx, task, "sent", ""); err != nil {
		return err
	}
	result, sendErr := sendGatewayImage(call, client, task, saved, params, refs)
	final, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()
	task.UpstreamTaskID = result.RequestID
	var bill *metering.Receipt
	if task.NewAPIReceipts {
		bill = s.readGatewayImageBill(final, task, client)
	}
	platform.ObserveRoute(ctx, s.DB.ORM, task.ConnectionID, channelModelID(task, saved), policy.Request,
		result.Status, result.RetryAfter, sendErr != nil)
	if sendErr != nil {
		if result.RequestID != "" {
			if err := s.update(final, task.ID, map[string]any{"upstream_task_id": result.RequestID}); err != nil {
				return err
			}
		}
		if result.Rejected && (!task.NewAPIReceipts || result.RequestID == "" || bill != nil) {
			return s.rejectSubmission(final, task, result.ErrorCode, bill)
		}
		return s.finishTask(final, task.ID, "uncertain", result.ErrorCode, "uncertain", bill)
	}
	receipt := apimart.Task{ImageURL: result.URL, Bill: bill, Usage: result.Usage}
	if err := s.checkpointOutputs(final, task, receipt, saved, policy); err != nil {
		if errors.Is(err, platform.ErrQuota) {
			return s.finishTask(final, task.ID, "failed", "resource_quota_exceeded", "uncertain", bill)
		}
		return err
	}
	return river.JobSnooze(time.Second)
}

func sendGatewayImage(
	ctx context.Context,
	client *newapi.Client,
	task Task,
	saved runtimeSnapshot,
	params map[string]any,
	refs []newapi.ImageReference,
) (newapi.ImageResult, error) {
	prompt := frozenImagePrompt(task, saved)
	p := saved.Protocol
	if p == nil || !p.OpenAIImage {
		return client.GenerateImage(ctx, task.UpstreamModel, prompt)
	}
	// Flare v1 accepted no choices and always sent these values.
	size, quality := "1024x1024", "medium"
	if p.Parameters["size"] != "" {
		size, _ = params[p.Parameters["size"]].(string)
		quality, _ = params[p.Parameters["quality"]].(string)
	}
	options := newapi.ImageOptions{Size: size, Quality: quality}
	if key := p.Parameters["background"]; key != "" {
		options.Background, _ = params[key].(string)
		options.OutputFormat, _ = params["outputFormat"].(string)
		options.UseMask, _ = params["useMask"].(bool)
	}
	if len(refs) > 0 {
		return client.EditOpenAIImage(ctx, task.UpstreamModel, prompt, options, refs)
	}
	return client.GenerateOpenAIImage(ctx, task.UpstreamModel, prompt, options)
}

func (s *Service) readGatewayImageBill(ctx context.Context, task Task, client *newapi.Client) *metering.Receipt {
	receipt, err := client.Consumption(ctx, task.UpstreamTaskID, task.UpstreamModel)
	if err != nil {
		return nil
	}
	return receipt.Receipt()
}

func (s *Service) imageOutputBytes(ctx context.Context, task Task, location string) ([]byte, error) {
	if !task.Synchronous || !strings.HasPrefix(location, "data:") {
		return s.Upstream.Download(ctx, location)
	}
	head, encoded, ok := strings.Cut(location, ",")
	if !ok ||
		(head != "data:image/png;base64" && head != "data:image/jpeg;base64" && head != "data:image/webp;base64") {
		return nil, storage.ErrInvalid
	}
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || len(data) > 30<<20 {
		return nil, storage.ErrInvalid
	}
	return data, nil
}

// Some gateways return alpha even for opaque requests. Keep opaque originals byte-for-byte
// and composite only the remaining transparency over white, after storage size validation.
func opaqueImageOutput(data []byte) ([]byte, error) {
	src, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, storage.ErrInvalid
	}
	if im, ok := src.(interface{ Opaque() bool }); ok && im.Opaque() {
		return data, nil
	}
	out := image.NewRGBA(src.Bounds())
	draw.Draw(out, out.Bounds(), image.White, image.Point{}, draw.Src)
	draw.Draw(out, out.Bounds(), src, src.Bounds().Min, draw.Over)
	var encoded bytes.Buffer
	if err = png.Encode(&encoded, out); err != nil {
		return nil, err
	}
	return encoded.Bytes(), nil
}
