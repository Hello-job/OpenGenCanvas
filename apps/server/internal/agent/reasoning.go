package agent

// Ported from open-ai-canvas cloud_agent_stream.go @ 39b8116d (MIT).
// Same bounded UTF-8 delta publisher, integrated with OpenGenCanvas's run lock and
// durable step/event transaction instead of the source repository snapshot.
import (
	"bytes"
	"context"
	"encoding/json"
	"slices"
	"unicode/utf8"

	"gorm.io/gorm"

	"openmera.local/server/internal/models"
	"openmera.local/server/internal/platform"
	"openmera.local/server/internal/sales"
	"openmera.local/server/internal/storefront"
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

func reasoningDelta(delta string, written int) string {
	remaining := 32000 - written
	if remaining <= 0 {
		return ""
	}
	if len(delta) > remaining {
		delta = delta[:remaining]
		for !utf8.ValidString(delta) {
			delta = delta[:len(delta)-1]
		}
	}
	return delta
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
