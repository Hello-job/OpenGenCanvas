package agent

import (
	"encoding/json"
	"errors"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/agent/skills"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/skillruntime"
	"strings"
	"time"
)

type CodeProject struct {
	ID        string    `json:"id" gorm:"primaryKey"`
	UserID    string    `json:"-"`
	SessionID string    `json:"-"`
	Title     string    `json:"title"`
	Revision  int64     `json:"revision"`
	CreatedAt time.Time `json:"createdAt"`
}

func (CodeProject) TableName() string { return "agent_code_projects" }

type CodeVersion struct {
	ProjectID string      `json:"projectId" gorm:"primaryKey"`
	Revision  int64       `json:"revision" gorm:"primaryKey;autoIncrement:false"`
	RunID     string      `json:"runId"`
	Readme    string      `json:"readme"`
	Program   codeProgram `json:"program" gorm:"serializer:json;type:jsonb"`
	CreatedAt time.Time   `json:"createdAt"`
}

func (CodeVersion) TableName() string { return "agent_code_versions" }

type codeProgram struct {
	Language string            `json:"language"`
	Source   string            `json:"source"`
	Files    map[string]string `json:"files"`
	Args     []string          `json:"args"`
}

func (p codeProgram) runtime() skillruntime.Input {
	return skillruntime.Input{Language: p.Language, Source: p.Source, Files: p.Files, Args: p.Args}
}

type CodeFile struct {
	ID    string `json:"id"`
	Path  string `json:"path"`
	Bytes int64  `json:"bytes"`
	URL   string `json:"url"`
}
type CodeExecution struct {
	StepID    int64 `gorm:"primaryKey;autoIncrement:false"`
	RunID     string
	ProjectID string
	Revision  int64
	Status    string
	Files     []CodeFile `gorm:"serializer:json;type:jsonb"`
	CreatedAt time.Time
}

func (CodeExecution) TableName() string { return "agent_code_executions" }

type CodePublication struct {
	ID              string     `json:"id" gorm:"primaryKey"`
	RunID           string     `json:"runId"`
	ProjectID       string     `json:"projectId"`
	Revision        int64      `json:"revision"`
	ExecutionStepID int64      `json:"executionStepId"`
	Files           []CodeFile `json:"files" gorm:"serializer:json;type:jsonb"`
	CreatedAt       time.Time  `json:"createdAt"`
}

func (CodePublication) TableName() string { return "agent_code_publications" }
func textSchema(maximum int) map[string]any {
	return map[string]any{"type": "string", "minLength": 1, "maxLength": maximum}
}
func revisionSchema() map[string]any { return map[string]any{"type": "integer", "minimum": 0} }
func codeInputsSchema() map[string]any {
	return map[string]any{"type": "array", "maxItems": 16, "items": object(map[string]any{
		"path": textSchema(256), "assetId": textSchema(36), "outputId": textSchema(36),
		"kind": map[string]any{"type": "string", "enum": []string{"image", "video", "audio"}},
	}, "path")}
}
func codeDefinitions() []toolDefinition {
	defs := []toolDefinition{
		{"code_project_status",
			"读取代码工程",
			"Read the current authorized project, latest source/README and publications. " +
				"Prior versions are immutable. No arbitrary project ID is accepted.", object(nil)},
		{"code_checkpoint",
			"保存代码检查点",
			"Save a complete runnable source and README. Use the last read expectedRevision. " +
				"A conflict requires rereading and deliberately merging; never overwrite blindly. " +
				"Files live under /workspace/files.", object(map[string]any{
				"expectedRevision": revisionSchema(),
				"readme":           textSchema(12000),
				"language": map[string]any{"type": "string",
					"enum": []string{"python",
						"javascript"}},
				"source": textSchema(64000),
				"files": map[string]any{"type": "object",
					"maxProperties": 64,
					"additionalProperties": map[string]any{"type": "string",
						"maxLength": 64000}},
				"args": map[string]any{"type": "array",
					"maxItems": 64,
					"items": map[string]any{"type": "string",
						"maxLength": 4096}},
			}, "expectedRevision", "readme", "language", "source", "files", "args")},
		{"code_run", "运行代码工程", "Run the exact saved revision offline with the delegation's fixed authorized " +
			"inputs. Writes outputs to /workspace/out. A successful receipt is required to " +
			"publish. Do not rerun an uncertain execution.",
			object(map[string]any{"expectedRevision": revisionSchema()},
				"expectedRevision")},
		{"code_publish", "发布代码成果", "Publish outputs of a successful execution of the exact current revision. No " +
			"generation or canvas writes. Repeated calls return the same publication.",
			object(map[string]any{"expectedRevision": revisionSchema()},
				"expectedRevision")},
		{"code_runtime",
			"查询代码运行环境",
			"Read the actual offline runtime capabilities; does not run user code.",
			object(nil)},
	}
	defs = append(defs, todoDefinitions()...)
	return append(defs, continuationDefinitions()[0])
}
func prepareCodeProject(tx *gorm.DB, r Run, in delegationInput) (CodeProject, error) {
	project := CodeProject{}
	if in.ProjectID == "" {
		if in.ExpectedRevision != 0 {
			return project, ErrConflict
		}
		project = CodeProject{ID: id(), UserID: r.UserID, SessionID: r.SessionID, Title: in.Title}
		return project, tx.Create(&project).Error
	}
	err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&project,
		"id=? AND user_id=? AND session_id=?", in.ProjectID, r.UserID, r.SessionID).Error
	if err != nil {
		return project, lookup(err)
	}
	if project.Revision != in.ExpectedRevision {
		return project, ErrConflict
	}
	return project, nil
}
func codeProjectForRun(tx *gorm.DB, r Run) (CodeProject, Delegation, error) {
	var d Delegation
	var p CodeProject
	if r.AgentID != "code" || r.ParentRunID == nil {
		return p, d, ErrInvalid
	}
	if err := tx.First(&d, "child_run_id=? AND parent_run_id=?", r.ID, *r.ParentRunID).Error; err != nil {
		return p, d, err
	}
	err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&p, "id=? AND user_id=?", d.ProjectID, r.UserID).Error
	return p, d, err
}
func (s *Service) validateCodeInputs(tx *gorm.DB, r Run, inputs []skillInputRef) error {
	seen := map[string]bool{}
	for _, ref := range inputs {
		if !skills.ValidResourcePath(ref.Path) || len(ref.Path) > 256 || seen[ref.Path] ||
			(ref.AssetID == "") == (ref.OutputID == "") {
			return ErrInvalid
		}
		seen[ref.Path] = true
		if ref.OutputID != "" {
			var count int64
			if err := tx.Model(&skillOutput{}).Where("id=? AND user_id=? AND session_id=?",
				ref.OutputID,
				r.UserID,
				r.SessionID).Count(&count).Error; err != nil {
				return err
			}
			if count != 1 {
				return ErrNotFound
			}
			continue
		}
		table := map[string]string{"image": "image_assets", "video": "video_assets", "audio": "audio_assets"}[ref.Kind]
		if table == "" || !validID(ref.AssetID) {
			return ErrInvalid
		}
		if _, err := scope.Resource(tx, r.UserID, table, ref.AssetID, scope.Read); err != nil {
			return ErrNotFound
		}
	}
	return nil
}
func (s *Service) codeProjectTool(tx *gorm.DB, r Run, name string, args json.RawMessage) (any, string, error) {
	p, _, err := codeProjectForRun(tx, r)
	if err != nil {
		return nil, "", err
	}
	switch name {
	case "code_project_status":
		if decodeArgs(args, &struct{}{}) != nil {
			return nil, "invalid_tool_arguments", nil
		}
		var version *CodeVersion
		if p.Revision > 0 {
			version = &CodeVersion{}
			if err := tx.First(version, "project_id=? AND revision=?", p.ID, p.Revision).Error; err != nil {
				return nil, "", err
			}
		}
		return map[string]any{"project": p, "version": version}, "", nil
	case "code_read_output":
		return s.readCodeOutput(tx, r, p, args)
	case "code_checkpoint":
		return saveCodeCheckpoint(tx, r, p, args)
	case "code_publish":
		return s.publishCode(tx, r, p, args)
	}
	return nil, "invalid_tool_arguments", nil
}
func saveCodeCheckpoint(tx *gorm.DB, r Run, p CodeProject, args json.RawMessage) (any, string, error) {
	var in struct {
		codeProgram
		ExpectedRevision int64  `json:"expectedRevision"`
		Readme           string `json:"readme"`
	}
	if decodeArgs(args,
		&in) != nil || in.runtime().Validate() != nil || strings.TrimSpace(in.Readme) == "" || len(in.Readme) > 24000 {
		return nil, "invalid_tool_arguments", nil
	}
	if in.ExpectedRevision != p.Revision {
		return map[string]any{"revision": p.Revision}, "code_revision_changed", nil
	}
	if p.Revision > 0 {
		var previous CodeVersion
		if err := tx.First(&previous, "project_id=? AND revision=?", p.ID, p.Revision).Error; err != nil {
			return nil, "", err
		}
		if hash(previous.Program) == hash(in.codeProgram) && previous.Readme == in.Readme {
			return map[string]any{"projectId": p.ID, "revision": p.Revision, "saved": true}, "", nil
		}
	}
	v := CodeVersion{ProjectID: p.ID, Revision: p.Revision + 1, RunID: r.ID, Readme: in.Readme, Program: in.codeProgram}
	if err := tx.Create(&v).Error; err != nil {
		return nil, "", err
	}
	if err := tx.Model(&p).Update("revision", v.Revision).Error; err != nil {
		return nil, "", err
	}
	return map[string]any{"projectId": p.ID, "revision": v.Revision, "saved": true}, "", nil
}
func (s *Service) publishCode(tx *gorm.DB, r Run, p CodeProject, args json.RawMessage) (any, string, error) {
	var in struct {
		ExpectedRevision int64 `json:"expectedRevision"`
	}
	if decodeArgs(args, &in) != nil {
		return nil, "invalid_tool_arguments", nil
	}
	if in.ExpectedRevision != p.Revision {
		return nil, "code_revision_changed", nil
	}
	var publication CodePublication
	err := tx.First(&publication, "run_id=? AND project_id=? AND revision=?", r.ID, p.ID, p.Revision).Error
	if err == nil {
		if err := s.validateCodePublication(tx, r, publication); err != nil {
			return nil, "code_acceptance_required", err
		}
		return publication, "", nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, "", err
	}
	var execution CodeExecution
	err = tx.Where("run_id=? AND project_id=? AND revision=? AND status='succeeded'",
		r.ID,
		p.ID,
		p.Revision).Order("step_id DESC").First(&execution).Error
	if errors.Is(err, gorm.ErrRecordNotFound) || (err == nil && len(execution.Files) == 0) {
		return nil, "code_successful_output_required", nil
	}
	if err != nil {
		return nil, "", err
	}
	check, err := s.checkCodeExecution(tx, r, p, execution)
	if err != nil {
		return nil, "", err
	}
	if check != nil && check.Status != "passed" {
		return map[string]any{"error": "code_acceptance_required", "acceptance": check},
			"code_acceptance_required", nil
	}
	publication = CodePublication{ID: id(),
		RunID:           r.ID,
		ProjectID:       p.ID,
		Revision:        p.Revision,
		ExecutionStepID: execution.StepID,
		Files:           execution.Files}
	return publication, "", tx.Create(&publication).Error
}
