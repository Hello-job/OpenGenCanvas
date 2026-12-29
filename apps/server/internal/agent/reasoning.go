package agent

import (
	"bytes"
	"context"
	"encoding/json"
	"slices"
	"unicode/utf8"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/sales"
	"opengencanvas.local/server/internal/storefront"
)

func (s *Service) resolveReasoning(tx *gorm.DB, user string, in Input,
	options *MediaOptions, prompt resolvedPrompt, resources platform.ResourcePolicy,
	imageTool, special bool) (storefront.ChatExecution, error) {
	intent := models.RouteIntent{Seed: "personal:" + user,
		RequestID: in.RequestID, PromptLength: utf8.RuneCountInString(in.Text),
		Images: prompt.imageCount(), NativeVideo: prompt.NativeVideo,
		RequireImages: imageTool, ReasoningEffort: options.ReasoningEffort}
	for _, file := range prompt.Files {
		intent.AddDocument(file.ByteSize)
	}
	if in.Script != nil {
		intent.ChatScope = "script"
	} else if !imageTool && !special {
		intent.ChatScope = "agent"
	}
	if prompt.NativeVideo {
		for _, ref := range prompt.ScriptMedia {
			if ref.Kind == "video" {
				intent.Videos++
			}
		}
	}
	selected, err := s.Models.WithDB(tx).
		WithChatResources(resources).
		ResolveChatIntent(
			sales.WithActor(tx.Statement.Context, user),
			in.ModelID,
			in.ModelRevision,
			intent,
		)
	if err != nil {
		return selected, err
	}
	err = applyReasoningEffort(&selected.Config, options)
	return selected, err
}

func applyReasoningEffort(config *models.ChatConfig, options *MediaOptions) error {
	effort := options.ReasoningEffort
	if effort == "" {
		effort = config.ReasoningEffort
	}
	if effort != "provider-default" && !slices.Contains(config.AllowedReasoningEfforts, effort) {
		return ErrInvalid
	}
	config.ReasoningEffort = effort
	options.ReasoningEffort = effort
	return nil
}

// Match the octet limit on agent_steps.reasoning_text. A partial rune cannot
// be persisted or emitted to the client, even if a provider chunk is malformed.
func reasoningDelta(delta string, written int) string {
	const maxReasoningBytes = 32_000
	if written < 0 || written >= maxReasoningBytes {
		return ""
	}
	chunk := delta[:min(len(delta), maxReasoningBytes-written)]
	for offset, value := range chunk {
		if value == utf8.RuneError {
			if _, n := utf8.DecodeRuneInString(chunk[offset:]); n == 1 {
				return chunk[:offset]
			}
		}
	}
	return chunk
}

func (s *Service) recordReasoning(ctx context.Context, rid string, step *Step, delta string) error {
	return s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		run, err := lockRun(tx, rid)
		if err != nil {
			return err
		}
		// A late stream may not publish into a stopped/replaced execution.
		if run.Status != "running" {
			return nil
		}
		var current Step
		if err := tx.First(&current, "id = ? AND run_id = ?", step.ID, rid).Error; err != nil {
			return err
		}
		if current.Status != "sending" {
			return nil
		}
		delta = reasoningDelta(delta, len(current.ReasoningText))
		if delta == "" {
			return nil
		}
		current.ReasoningText += delta
		if err := tx.Model(&current).Update("reasoning_text", current.ReasoningText).Error; err != nil {
			return err
		}
		if err := appendExecutionEvent(tx, &run, "reasoning_delta", &current, nil, "", "", 0, delta); err != nil {
			return err
		}
		step.ReasoningText = current.ReasoningText
		return nil
	})
}

// Only the provider's textual reasoning channel is public. Never copy arbitrary
// provider fields, encrypted thinking blocks, signatures or tool-call arguments.
func chunkReasoning(line []byte) string {
	line = bytes.TrimSpace(line)
	if !bytes.HasPrefix(line, []byte("data:")) {
		return ""
	}
	var chunk struct {
		Choices []struct {
			Index int `json:"index"`
			Delta struct {
				Content   string `json:"reasoning_content"`
				Reasoning string `json:"reasoning"`
			} `json:"delta"`
		} `json:"choices"`
	}
	if json.Unmarshal(bytes.TrimSpace(line[5:]), &chunk) != nil {
		return ""
	}
	for _, choice := range chunk.Choices {
		if choice.Index != 0 {
			continue
		}
		if choice.Delta.Content != "" {
			return choice.Delta.Content
		}
		return choice.Delta.Reasoning
	}
	return ""
}
