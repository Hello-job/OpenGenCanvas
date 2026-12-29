package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"
	"unicode/utf8"
)

type chatInteraction struct {
	ID        string         `json:"id"`
	Kind      string         `json:"kind"`
	Status    string         `json:"status"`
	Revision  int64          `json:"revision"`
	Questions []chatQuestion `json:"questions"`
}

type chatQuestion struct {
	ID          string `json:"id"`
	Title       string `json:"title"`
	Multiple    bool   `json:"multiple"`
	AllowCustom bool   `json:"allowCustom"`
	Options     []struct {
		ID    string `json:"id"`
		Label string `json:"label"`
	} `json:"options"`
}

type chatAnswer struct {
	QuestionID string   `json:"questionId"`
	OptionIDs  []string `json:"optionIds"`
	Text       string   `json:"text"`
}

func showChatQuestion(w io.Writer, question chatQuestion) {
	fmt.Fprintln(w, terminalText(question.Title))
	for i, option := range question.Options {
		fmt.Fprintf(w, "  %d. %s\n", i+1, terminalText(option.Label))
	}
}

func (s *conversation) answer(ctx context.Context, item chatInteraction, input string) error {
	answer, e := parseChatAnswer(item.Questions[len(s.answers)], input)
	if e != nil {
		return e
	}
	s.answers = append(s.answers, answer)
	if len(s.answers) < len(item.Questions) {
		return nil
	}
	payload := map[string]any{
		"interactionId": item.ID, "expectedRevision": item.Revision, "requestId": newRequestID(),
		"answers": s.answers,
	}
	s.answers = nil
	fmt.Fprintln(s.out, "Working…")
	if _, e := s.client.call(ctx, answerTool, payload); e != nil {
		return s.recoveryError(e)
	}
	return s.refresh(ctx, false)
}

func parseChatAnswer(question chatQuestion, input string) (chatAnswer, error) {
	answer := chatAnswer{QuestionID: question.ID, OptionIDs: []string{}}
	custom, forceText := strings.CutPrefix(input, "/text ")
	if !forceText && len(question.Options) > 0 && strings.IndexFunc(input, nonChoiceRune) == -1 {
		parts := strings.Split(input, ",")
		if len(parts) > 1 && !question.Multiple {
			return answer, errors.New("select one option")
		}
		seen := map[int]bool{}
		for _, part := range parts {
			index, e := strconv.Atoi(strings.TrimSpace(part))
			if e != nil || index < 1 || index > len(question.Options) || seen[index] {
				return answer, errors.New("select distinct option numbers shown above")
			}
			seen[index] = true
			answer.OptionIDs = append(answer.OptionIDs, question.Options[index-1].ID)
		}
		return answer, nil
	}
	if !question.AllowCustom {
		return answer, errors.New("select an option by number")
	}
	answer.Text = strings.TrimSpace(custom)
	if answer.Text == "" || utf8.RuneCountInString(answer.Text) > 4000 {
		return answer, errors.New("enter an answer of 1 to 4000 characters")
	}
	return answer, nil
}

func nonChoiceRune(r rune) bool {
	return (r < '0' || r > '9') && r != ',' && r != ' ' && r != '\t'
}
