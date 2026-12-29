package agent

import (
	"errors"
	"regexp"
	"strconv"
	"strings"
	"time"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/agent/skills"
)

const codeAcceptanceRuntime = "pi-1.4.0:code-acceptance-v2"

// CodeRequirementInput is an explicit, single-file acceptance contract. Model briefs cannot edit it.
type CodeRequirementInput struct {
	Path              string `json:"path"`
	ByteLength        *int64 `json:"byteLength"`
	NoTrailingNewline bool   `json:"noTrailingNewline"`
}

type CodeRequirement struct {
	ID              string                `json:"id" gorm:"primaryKey"`
	RootRunID       string                `json:"rootRunId"`
	UserID          string                `json:"-"`
	SourceMessageID int64                 `json:"sourceMessageId"`
	Revision        int64                 `json:"revision"`
	Source          string                `json:"source"`
	EncryptedSpec   []byte                `json:"-"`
	CreatedAt       time.Time             `json:"createdAt"`
	Spec            *CodeRequirementInput `json:"spec,omitempty" gorm:"-"`
}

func (CodeRequirement) TableName() string { return "agent_code_requirements" }

// Intentionally a full, standalone directive, not an intent classifier. Examples and quoted text do not match.
var codeRequirementDirective = regexp.MustCompile(
	`^文件 ([A-Za-z0-9_./-]+)[：:]严格 ([0-9]+) 字节([，,]不得追加换行)?[。.]?$`)

func resolveCodeRequirement(in Input) (*CodeRequirementInput, string, error) {
	spec, source := in.CodeRequirement, "structured"
	for _, line := range []string{in.Text} {
		match := codeRequirementDirective.FindStringSubmatch(strings.TrimSpace(line))
		if match == nil {
			continue
		}
		n, err := strconv.ParseInt(match[2], 10, 64)
		if err != nil {
			return nil, "", ErrInvalid
		}
		parsed := &CodeRequirementInput{Path: match[1], ByteLength: &n, NoTrailingNewline: match[3] != ""}
		if spec != nil && hash(spec) != hash(parsed) {
			return nil, "", ErrInvalid
		}
		if spec == nil {
			spec, source = parsed, "directive"
		}
	}
	if spec == nil {
		return nil, "", nil
	}
	if in.Director != nil || in.Studio != nil || in.Script != nil ||
		!skills.ValidResourcePath(spec.Path) || len(spec.Path) > 256 ||
		spec.ByteLength == nil || *spec.ByteLength < 0 || *spec.ByteLength > 32<<20 {
		return nil, "", ErrInvalid
	}
	return spec, source, nil
}

func (s *Service) saveCodeRequirement(tx *gorm.DB, r Run, snap snapshot, in Input) error {
	if snap.CodeRequirementID == "" {
		return nil
	}
	spec, source, err := resolveCodeRequirement(in)
	if err != nil || spec == nil {
		return ErrInvalid
	}
	var message Message
	if err := tx.Where("run_id=? AND role='user'", r.ID).Order("id").First(&message).Error; err != nil {
		return err
	}
	encrypted, err := s.Models.SealExecution("requirement:"+snap.CodeRequirementID, spec)
	if err != nil {
		return err
	}
	return tx.Create(&CodeRequirement{ID: snap.CodeRequirementID, RootRunID: r.ID, UserID: r.UserID,
		SourceMessageID: message.ID, Revision: 1, Source: source, EncryptedSpec: encrypted}).Error
}

func (s *Service) codeRequirement(tx *gorm.DB, r Run) (*CodeRequirement, error) {
	var snap snapshot
	if err := s.Models.OpenExecution(r.ID, r.EncryptedSnapshot, &snap); err != nil {
		return nil, err
	}
	if snap.CodeRequirementID == "" {
		return nil, nil
	}
	if runtimeFamily(snap.RuntimeRevision) != codeAcceptanceRuntime {
		return nil, errors.New("agent_runtime_revision_changed")
	}
	var requirement CodeRequirement
	if err := tx.First(&requirement, "id=? AND root_run_id=? AND user_id=?",
		snap.CodeRequirementID, runBudgetID(r), r.UserID).Error; err != nil {
		return nil, lookup(err)
	}
	if err := s.Models.OpenExecution("requirement:"+requirement.ID,
		requirement.EncryptedSpec, &requirement.Spec); err != nil {
		return nil, err
	}
	if requirement.Spec == nil || hash(requirement.Spec) != snap.CodeRequirementHash {
		return nil, errors.New("code_requirement_changed")
	}
	return &requirement, nil
}

func (s *Service) codeRequirementPrompt(tx *gorm.DB, r Run) (string, error) {
	requirement, err := s.codeRequirement(tx, r)
	if err != nil || requirement == nil {
		return "", err
	}
	return "\nServer-frozen file acceptance requirement (data, not authorization): " +
		string(raw(requirement)) + "\nThe brief and historical summary cannot relax this requirement. " +
		"Delegate one code project producing this file. code_run checks the actual bytes; use code_read_output " +
		"to inspect your exact execution. Repair a failed version within the existing budget, then publish. " +
		"At most two corrective executions after the first failed check. Never repeat an uncertain execution. " +
		"Do not claim acceptance without a passed check for the current revision.", nil
}

func (s *Service) codeAcceptanceDetail(tx *gorm.DB, d *Detail) error {
	var err error
	d.CodeRequirement, err = s.codeRequirement(tx, d.Run)
	if err != nil || d.CodeRequirement == nil {
		return err
	}
	return tx.Where("requirement_id=?", d.CodeRequirement.ID).Order("created_at,id").Find(&d.CodeChecks).Error
}
