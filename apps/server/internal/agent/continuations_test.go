package agent

import (
	"strings"
	"testing"
)

func TestQuestionAndAnswerValidation(t *testing.T) {
	questions := []Question{{ID: "format", Title: "选择版式", Options: []QuestionOption{{ID: "wide", Label: "横向"}, {ID: "square", Label: "方形"}}, AllowCustom: true}}
	if !validateQuestions(questions) {
		t.Fatal("valid question rejected")
	}
	for name, answers := range map[string][]Answer{
		"missing": {}, "foreign": {{QuestionID: "other", OptionIDs: []string{"wide"}}}, "duplicate option": {{QuestionID: "format", OptionIDs: []string{"wide", "wide"}}}, "multiple in single": {{QuestionID: "format", OptionIDs: []string{"wide", "square"}}}, "foreign option": {{QuestionID: "format", OptionIDs: []string{"other"}}}, "empty": {{QuestionID: "format", Text: "  "}}, "too long": {{QuestionID: "format", Text: strings.Repeat("a", 4001)}},
	} {
		t.Run(name, func(t *testing.T) {
			if validateAnswers(questions, answers) {
				t.Fatal("invalid answer accepted")
			}
		})
	}
	if !validateAnswers(questions, []Answer{{QuestionID: "format", OptionIDs: []string{"wide"}}}) || !validateAnswers(questions, []Answer{{QuestionID: "format", Text: "竖向"}}) {
		t.Fatal("valid answer rejected")
	}
	questions[0].AllowCustom = false
	if validateAnswers(questions, []Answer{{QuestionID: "format", OptionIDs: []string{"wide"}, Text: "custom"}}) {
		t.Fatal("custom input bypassed options")
	}
	questions[0].Options = nil
	if validateQuestions(questions) {
		t.Fatal("unanswerable question accepted")
	}
	questions[0].AllowCustom = true
	if !validateQuestions(questions) {
		t.Fatal("free text question rejected")
	}
	questions = append(questions, questions[0])
	if validateQuestions(questions) {
		t.Fatal("duplicate question IDs")
	}
}
