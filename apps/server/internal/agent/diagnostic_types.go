package agent

import (
	"encoding/json"
	"time"

	"opengencanvas.local/server/internal/credits"
)

type RunDiagnostics struct {
	RunID      string          `json:"runId"`
	RootRunID  string          `json:"rootRunId"`
	CapturedAt time.Time       `json:"capturedAt"`
	Runs       []DiagnosticRun `json:"runs"`
}

type DiagnosticRun struct {
	RunID                 string            `json:"runId"`
	ParentRunID           *string           `json:"parentRunId,omitempty"`
	AgentID               string            `json:"agentId"`
	ModelRevision         string            `json:"modelRevision"`
	RuntimeRevision       string            `json:"runtimeRevision,omitempty"`
	ModelSteps            int               `json:"modelSteps"`
	ToolSteps             int               `json:"toolSteps"`
	SkillRevision         string            `json:"skillRevision"`
	Status                string            `json:"status"`
	Phase                 string            `json:"phase"`
	WaitingSince          *time.Time        `json:"waitingSince,omitempty"`
	FailureStepID         *int64            `json:"failureStepId,omitempty"`
	WaitingReason         string            `json:"waitingReason"`
	CurrentStepID         *int64            `json:"currentStepId,omitempty"`
	ErrorCode             string            `json:"errorCode"`
	FailureClass          string            `json:"failureClass"`
	NextAction            string            `json:"nextAction"`
	ExecutionMilliseconds int64             `json:"executionMilliseconds"`
	WorkerAttempt         int               `json:"workerAttempt"`
	Generation            int64             `json:"generation"`
	EventCursor           int64             `json:"eventCursor"`
	Billing               *credits.Receipt  `json:"billing,omitempty"`
	Steps                 []DiagnosticStep  `json:"steps"`
	Events                []DiagnosticEvent `json:"events"`
	Media                 []DiagnosticMedia `json:"media"`
	ArtifactIDs           []string          `json:"artifactIds"`
	PublicationIDs        []string          `json:"publicationIds"`
}

type DiagnosticStep struct {
	ID           int64            `json:"id"`
	Kind         string           `json:"kind"`
	Name         string           `json:"name"`
	Status       string           `json:"status"`
	Outcome      string           `json:"outcome"`
	ErrorCode    string           `json:"errorCode"`
	FailureClass string           `json:"failureClass"`
	StartedAt    *time.Time       `json:"startedAt,omitempty"`
	FinishedAt   *time.Time       `json:"finishedAt,omitempty"`
	Usage        json.RawMessage  `json:"usage,omitempty"`
	Billing      *credits.Receipt `json:"billing,omitempty"`
}

type DiagnosticEvent struct {
	Sequence   int64     `json:"sequence"`
	StepID     *int64    `json:"stepId,omitempty"`
	Type       string    `json:"type"`
	OccurredAt time.Time `json:"occurredAt"`
}

type DiagnosticMedia struct {
	ID                string           `json:"id"`
	StepID            int64            `json:"stepId"`
	Kind              string           `json:"kind"`
	ModelRevision     string           `json:"modelRevision"`
	Status            string           `json:"status"`
	CanvasID          *string          `json:"canvasId,omitempty"`
	CanvasNodeID      *string          `json:"canvasNodeId,omitempty"`
	InputAssetIDs     []string         `json:"inputAssetIds"`
	GenerationTaskID  *string          `json:"generationTaskId,omitempty"`
	GenerationStatus  string           `json:"generationStatus"`
	ErrorCode         string           `json:"errorCode"`
	CanvasResultState string           `json:"canvasResultState"`
	OutputAssetIDs    []string         `json:"outputAssetIds"`
	DurationMS        int64            `json:"durationMs,omitempty"`
	Billing           *credits.Receipt `json:"billing,omitempty"`
}
