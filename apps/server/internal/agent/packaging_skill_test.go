package agent

import (
	"fmt"
	"testing"
)

func TestQuestionOptionLimit(t *testing.T) {
	question := Question{ID: "roles", Title: "需要哪些图", Multiple: true}
	for i := 0; i < 12; i++ {
		question.Options = append(question.Options, QuestionOption{ID: fmt.Sprint(i), Label: fmt.Sprint(i)})
	}
	if !validateQuestions([]Question{question}) {
		t.Fatal("twelve options rejected")
	}
	question.Options = append(question.Options, QuestionOption{ID: "extra", Label: "extra"})
	if validateQuestions([]Question{question}) {
		t.Fatal("option limit not enforced")
	}
}
