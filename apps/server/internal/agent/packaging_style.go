package agent

import (
	"errors"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/agent/skills"
)

// Earlier frozen packaging revisions used packaging_style to bind reference images.
// New packaging_direction questions carry the chosen design through the ordinary answer.
func (s *Service) applyPackagingStyleAnswer(tx *gorm.DB, run *Run, answers []Answer) error {
	if run.SkillID != "packaging-workflow" || run.MediaOptions.SkillStyleID != "" {
		return nil
	}
	for _, answer := range answers {
		if answer.QuestionID != "packaging_style" || len(answer.OptionIDs) != 1 || answer.Text != "" ||
			answer.OptionIDs[0] == "recommend" {
			continue
		}
		var snap snapshot
		if err := s.Models.OpenExecution(run.ID, run.EncryptedSnapshot, &snap); err != nil {
			return err
		}
		frozen := snap
		if err := hydrateSkillPackage(tx, &frozen); err != nil {
			return err
		}
		style, err := skills.ResolveArchivedStyle(
			skills.Skill{ID: run.SkillID, Revision: run.SkillRevision},
			frozen.SkillArchive,
			answer.OptionIDs[0],
		)
		if errors.Is(err, skills.ErrNotFound) {
			return nil
		}
		if err != nil {
			return err
		}

		if s.Media == nil || s.Media.Storage == nil {
			return nil
		}
		canImport, err := s.canImportStyleReferences(tx, *run, snap, len(style.ReferenceImageIDs))
		if err != nil {
			return err
		}
		if !canImport {
			continue
		}
		snap.SkillStyle, err = s.importStyleReferences(tx, run.UserID, style)
		if err != nil {
			return err
		}
		run.MediaOptions.SkillStyleID = style.ID
		run.EncryptedSnapshot, err = s.Models.SealExecution(run.ID, snap)
		if err != nil {
			return err
		}
		return tx.Model(run).Select("MediaOptions", "EncryptedSnapshot").Updates(run).Error
	}
	return nil
}

// Keep the selected design direction for text-only work and models with
// too few reference slots. The skill also receives the option ID.
func (s *Service) canImportStyleReferences(tx *gorm.DB, run Run, snap snapshot, references int) (bool, error) {
	images, err := runPromptImages(tx, run)
	if err != nil {
		return false, err
	}
	count := len(images)
	if run.MediaOptions.Context != nil {
		count = max(count, len(run.MediaOptions.Context.SelectedNodeIDs))
	}
	needed := count + references

	for _, model := range snap.MediaModels {
		if model.Kind == "image" && model.MaxImages >= needed {
			return true, nil
		}
	}
	return false, nil
}
