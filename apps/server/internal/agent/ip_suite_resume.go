package agent

import (
	"gorm.io/gorm"
	"regexp"
	"strings"
)

// Bare continuation follows the last unfinished suite. Explicit skill choices
// and turns that start other work take precedence.
var ipResume = regexp.MustCompile(
	`(?i)^(请)?(继续(做|生成|完成|制作|上次的任务|上次的设计|全套|补齐)?|接着(做|生成|制作)?|补齐全套|完成剩余部分|continue|resume|keep going)$`,
)

func ipResumeRequest(text string) bool {
	return ipResume.MatchString(strings.Trim(strings.TrimSpace(text), "。！!，,. "))
}

func (s *Service) unfinishedIPSource(tx *gorm.DB, session Session) (string, error) {
	var history []struct{ ID, SkillID, Status, Text string }
	err := tx.Table("agent_runs r").Select("r.id,r.skill_id,r.status,m.content->>'text' AS text").
		Joins("JOIN agent_messages m ON m.run_id=r.id AND m.role='user'").
		Where("r.session_id=? AND r.user_id=? AND r.parent_run_id IS NULL", session.ID, session.UserID).
		Order("r.turn DESC").Scan(&history).Error
	if err != nil {
		return "", err
	}
	for _, turn := range history {
		if turn.SkillID == "brand-ip-suite" {
			if turn.Status == "succeeded" {
				return "", nil
			}
			return s.ipSourceRunID(tx, turn.ID)
		}
		// Older clients sent some continuation turns without a skill. A
		// failed stage selection may occur between the suite and a bare resume.
		if turn.SkillID != "" {
			break
		}
		if !ipResumeRequest(turn.Text) {
			if turn.Status != "uncertain" && turn.Status != "failed" {
				break
			}
			switch strings.TrimSpace(turn.Text) {
			case "基础", "品牌基础", "角色设定", "应用物料", "品牌手册":
			default:
				return "", nil
			}
			var steps int64
			if err := tx.Model(&Step{}).
				Where("run_id=? AND kind='tool' AND status='completed'", turn.ID).
				Count(&steps).Error; err != nil {
				return "", err
			}
			if steps != 0 {
				break
			}
		}
	}
	return "", nil
}

func (s *Service) ipSourceRunID(tx *gorm.DB, id string) (string, error) {
	var previous Run
	if err := tx.First(&previous, "id=?", id).Error; err != nil {
		return "", err
	}
	var snap snapshot
	if err := s.Models.OpenExecution(previous.ID, previous.EncryptedSnapshot, &snap); err != nil {
		return "", err
	}
	if snap.IPSourceRunID != "" {
		return snap.IPSourceRunID, nil
	}
	return previous.ID, nil
}
