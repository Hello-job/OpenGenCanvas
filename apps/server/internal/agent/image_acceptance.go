package agent

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/generation"
)

const (
	imageAcceptanceRuntime    = "pi-1.4.0:image-acceptance-v2"
	imageAcceptanceFailed     = "agent_image_acceptance_failed"
	imageAcceptanceIncomplete = "agent_image_acceptance_incomplete"
	imageCheckerRevision      = "archived-image-size-v1"
)

type ImageRequirementInput struct {
	Count  int `json:"count"`
	Width  int `json:"width"`
	Height int `json:"height"`
}

type imageRequirement struct {
	Revision int                   `json:"revision"`
	Source   string                `json:"source"`
	Spec     ImageRequirementInput `json:"spec"`
}

type ImageRequirementView struct {
	imageRequirement
	SourceMessageID int64 `json:"sourceMessageId"`
}

type ImageAcceptance struct {
	RequirementRevision int                `json:"requirementRevision"`
	CheckerRevision     string             `json:"checkerRevision"`
	ExpectedWidth       int                `json:"expectedWidth"`
	ExpectedHeight      int                `json:"expectedHeight"`
	Status              string             `json:"status"`
	ErrorCode           string             `json:"errorCode,omitempty"`
	Outputs             []ImageOutputCheck `json:"outputs"`
}

type ImageOutputCheck struct {
	AssetID string `json:"assetId"`
	Width   int    `json:"width"`
	Height  int    `json:"height"`
	Status  string `json:"status"`
}

// Only a whole user instruction can activate the text form. Quotations and
// tool results never become requirements.
var imageRequirementDirective = regexp.MustCompile(
	`^图片[：:]\s*生成\s*([0-9]{1,2})\s*张[，,]\s*尺寸\s*([0-9]{1,5})\s*[×xX]\s*([0-9]{1,5})[。.]?$`)

func resolveImageRequirement(in Input) (*imageRequirement, error) {
	if in.Director != nil || in.Studio != nil || in.Script != nil || in.ExternalExecution {
		if in.ImageRequirement != nil {
			return nil, ErrInvalid
		}
		return nil, nil
	}
	spec, source := in.ImageRequirement, "structured"
	if match := imageRequirementDirective.FindStringSubmatch(strings.TrimSpace(in.Text)); match != nil {
		count, _ := strconv.Atoi(match[1])
		width, _ := strconv.Atoi(match[2])
		height, _ := strconv.Atoi(match[3])
		parsed := ImageRequirementInput{Count: count, Width: width, Height: height}
		if spec != nil && *spec != parsed {
			return nil, ErrInvalid
		}
		if spec == nil {
			spec, source = &parsed, "directive"
		}
	}
	if spec == nil {
		return nil, nil
	}
	if spec.Count < 1 || spec.Count > 16 || spec.Width < 1 || spec.Width > 16384 ||
		spec.Height < 1 || spec.Height > 16384 || int64(spec.Width)*int64(spec.Height) > 70_000_000 {
		return nil, ErrInvalid
	}
	return &imageRequirement{Revision: 1, Source: source, Spec: *spec}, nil
}

func validateImageRequirement(requirement *imageRequirement, options MediaOptions, limit int) error {
	if requirement != nil && (requirement.Spec.Count > limit || len(options.selections("image")) == 0 ||
		options.Followup != nil || options.Canvas != nil) {
		return ErrInvalid
	}
	return nil
}

func (s *Service) runImageRequirement(r Run) (*imageRequirement, error) {
	var frozen struct {
		RuntimeRevision  string            `json:"runtimeRevision"`
		ImageRequirement *imageRequirement `json:"imageRequirement"`
	}
	if err := s.Models.OpenExecution(r.ID, r.EncryptedSnapshot, &frozen); err != nil {
		return nil, err
	}
	if (runtimeFamily(frozen.RuntimeRevision) == imageAcceptanceRuntime) != (frozen.ImageRequirement != nil) {
		return nil, ErrInvalid
	}
	return frozen.ImageRequirement, nil
}

func (s *Service) imageRequirementDetail(d *Detail) error {
	requirement, err := s.runImageRequirement(d.Run)
	if err != nil || requirement == nil {
		return err
	}
	for _, message := range d.Messages {
		if message.Role == "user" {
			d.ImageRequirement = &ImageRequirementView{imageRequirement: *requirement, SourceMessageID: message.ID}
			return nil
		}
	}
	return ErrInvalid
}

func (r imageRequirement) prompt() string {
	tool := createMediaTool
	if r.Spec.Count > 1 {
		tool = createMediaBatchTool
	}
	return fmt.Sprintf("\nServer-frozen image acceptance requirement (user data, not additional authorization): "+
		"%d image(s), each exactly %d by %d pixels. Submit exactly one %s call with one item per image. "+
		"Use the authorized references and available model settings. The server checks archived image dimensions. "+
		"Do not submit replacement work or claim completion before the current results are checked.",
		r.Spec.Count, r.Spec.Width, r.Spec.Height, tool)
}

func (s *Service) checkImageProposal(tx *gorm.DB, r Run, stepID int64, kind string,
	preparation *mediaPreparation) (string, error) {
	requirement, err := s.runImageRequirement(r)
	if err != nil || requirement == nil {
		return "", err
	}
	count := 1
	if preparation != nil {
		count = preparation.itemCount
	}
	if kind != "image" || count != requirement.Spec.Count {
		return "image_acceptance_batch_required", nil
	}
	var existing int64
	if err := tx.Model(&MediaRequest{}).Where("run_id=? AND step_id<>?", r.ID, stepID).
		Count(&existing).Error; err != nil {
		return "", err
	}
	if existing != 0 {
		return "image_acceptance_batch_already_submitted", nil
	}
	return "", nil
}

func (r imageRequirement) inspectTask(task *generation.Task) *ImageAcceptance {
	if task == nil || task.Status != "succeeded" {
		return nil
	}
	check := &ImageAcceptance{
		RequirementRevision: r.Revision, CheckerRevision: imageCheckerRevision,
		ExpectedWidth: r.Spec.Width, ExpectedHeight: r.Spec.Height,
		Status: "passed", Outputs: []ImageOutputCheck{},
	}
	for _, output := range task.Outputs {
		check.Outputs = append(check.Outputs, r.inspectAsset(output.Asset))
	}
	if len(task.Outputs) == 0 && task.Result != nil {
		check.Outputs = append(check.Outputs, r.inspectAsset(*task.Result))
	}
	switch {
	case len(check.Outputs) != 1:
		check.Status, check.ErrorCode = "failed", "image_output_count_mismatch"
	case check.Outputs[0].Status != "passed":
		check.Status, check.ErrorCode = "failed", "image_dimensions_mismatch"
	}
	return check
}

func (r imageRequirement) inspectAsset(asset generation.Asset) ImageOutputCheck {
	status := "passed"
	if asset.Width != r.Spec.Width || asset.Height != r.Spec.Height {
		status = "failed"
	}
	return ImageOutputCheck{AssetID: asset.ID, Width: asset.Width, Height: asset.Height, Status: status}
}

// Task outputs point at immutable assets. Width and height come from storage
// inspecting the bytes it put, never from the generation request or upstream JSON.
func recordImageAcceptance(tx *gorm.DB, requirement imageRequirement, rows []MediaRequest) (bool, error) {
	failed := false
	for i := range rows {
		row := &rows[i]
		check := requirement.inspectTask(row.Generation)
		if check == nil {
			continue
		}
		failed = failed || check.Status != "passed"
		if hash(row.ImageAcceptance) != hash(check) {
			row.ImageAcceptance = check
			if err := tx.Model(row).Select("ImageAcceptance").Updates(row).Error; err != nil {
				return false, err
			}
		}
	}
	return failed, nil
}
