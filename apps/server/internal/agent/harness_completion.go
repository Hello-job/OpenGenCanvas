package agent

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"gorm.io/gorm"
)

type harnessFeedback struct {
	RunID          string `gorm:"primaryKey"`
	AfterMessageID int64  `gorm:"primaryKey;autoIncrement:false"`
	RootRunID      string
	Feedback       string
	CreatedAt      time.Time
}

func (harnessFeedback) TableName() string { return "agent_harness_feedback" }

func supportedRuntime(revision string) bool {
	return settledMediaRuntime(revision) ||
		revision == asynchronousMediaRevision || revision == focusedMediaRevision ||
		revision == creativeChildRuntime || revision == imageCrewMemberRuntime
}

func (s *Service) addCodeAcceptanceContext(ctx context.Context, r Run, snap snapshot, start map[string]any) error {
	prompt, err := s.codeRequirementPrompt(s.DB.ORM.WithContext(ctx), r)
	if err != nil {
		return err
	}
	if prompt != "" {
		start["systemPrompt"] = start["systemPrompt"].(string) + prompt
		start["codeAcceptance"] = true
	}
	return nil
}

func (s *Service) codeAcceptanceSatisfied(tx *gorm.DB, r Run) (bool, error) {
	requirement, err := s.codeRequirement(tx, r)
	if err != nil || requirement == nil {
		return true, err
	}
	var publications []CodePublication
	query := tx.Table("agent_code_publications p").Select("p.*").
		Joins("JOIN agent_runs r ON r.id=p.run_id").
		Joins("JOIN agent_code_projects c ON c.id=p.project_id AND c.revision=p.revision").
		Where("r.user_id=? AND r.root_run_id=?", r.UserID, runBudgetID(r))
	if r.AgentID == "code" {
		query = query.Where("p.run_id=?", r.ID)
	}
	if err := query.Find(&publications).Error; err != nil {
		return false, err
	}
	if len(publications) == 0 {
		return false, nil
	}
	for _, publication := range publications {
		var child Run
		if err := tx.First(&child, "id=? AND user_id=?", publication.RunID, r.UserID).Error; err != nil {
			return false, err
		}
		if err := s.validateCodePublication(tx, child, publication); err != nil {
			return false, err
		}
	}
	return true, nil
}

func (s *Service) checkCompletion(ctx context.Context, rid string) (json.RawMessage, error) {
	result := raw(map[string]any{"complete": true})
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		r, err := lockRun(tx, rid)
		if err != nil {
			return err
		}
		passed, err := s.codeAcceptanceSatisfied(tx, r)
		if err != nil {
			return err
		}
		if passed {
			state, err := s.ipReviewState(tx, r)
			if err != nil {
				return err
			}
			if state == "missing" {
				result, err = ipCompletionFeedback(tx, r)
			}
			return err
		}
		last, err := lastAssistant(tx, r.ID)
		if err != nil {
			return err
		}
		var message assistantMessage
		if json.Unmarshal(last.Content, &message) != nil || message.StopReason != "stop" {
			return ErrInvalid
		}
		feedback, err := s.completionFeedback(tx, r, last.ID)
		if err != nil {
			return err
		}
		result = raw(map[string]any{"complete": false, "feedback": feedback})
		return nil
	})
	return result, err
}

func (s *Service) completionFeedback(tx *gorm.DB, r Run, messageID int64) (string, error) {
	if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?, 123))",
		runBudgetID(r)).Error; err != nil {
		return "", err
	}
	var previous harnessFeedback
	err := tx.First(&previous, "run_id=? AND after_message_id=?", r.ID, messageID).Error
	if err == nil {
		return previous.Feedback, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return "", err
	}
	var snap snapshot
	if err := s.Models.OpenExecution(r.ID, r.EncryptedSnapshot, &snap); err != nil {
		return "", err
	}
	var count int64
	if err := tx.Model(&harnessFeedback{}).Where("root_run_id=?", runBudgetID(r)).Count(&count).Error; err != nil {
		return "", err
	}
	available, err := s.codeRepairAvailable(tx, r)
	if err != nil {
		return "", err
	}
	if !available || count >= int64(snap.CodeRepairLimit) {
		return "", errors.New("code_repair_limit")
	}
	feedback := "Harness verification: the required file has no valid publication for the current revision. " +
		"The task is not complete. Read project status and actual output, repair the failed requirement, " +
		"run and publish the current version within the remaining budget. Do not relax the frozen requirement " +
		"or repeat uncertain work. This diagnostic does not grant permissions."
	row := harnessFeedback{RunID: r.ID, AfterMessageID: messageID, RootRunID: runBudgetID(r), Feedback: feedback}
	return feedback, tx.Create(&row).Error
}

func currentHarnessFeedback(tx *gorm.DB, r Run) (string, error) {
	var feedback harnessFeedback
	err := tx.Where("run_id=? AND after_message_id=(SELECT max(id) FROM agent_messages WHERE run_id=?)",
		r.ID, r.ID).First(&feedback).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return "", nil
	}
	return feedback.Feedback, err
}
