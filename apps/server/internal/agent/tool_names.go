package agent

import "strings"

// The runtime revision is frozen at admission. Older workers reject the new
// revisions instead of silently constructing a different tool list on resume.
const (
	previousHarness         = "pi-1.4.0:harness-v2"
	previousCodeAcceptance  = "pi-1.4.0:code-acceptance-v1"
	previousImageAcceptance = "pi-1.4.0:image-acceptance-v1"
	previousImageCrew       = "pi-1.4.0:image-crew-v1"
)

// These pairs share completion and recovery rules, but not the model's tool names.
func runtimeFamily(revision string) string {
	switch revision {
	case previousHarness:
		return runtimeRevision
	case previousCodeAcceptance:
		return codeAcceptanceRuntime
	case previousImageAcceptance:
		return imageAcceptanceRuntime
	case previousImageCrew:
		return imageCrewRuntime
	default:
		return revision
	}
}

func usesPreviousToolNames(revision string) bool {
	return runtimeFamily(revision) != revision || revision == legacyMemoryRevision ||
		revision == focusedMediaRevision || revision == asynchronousMediaRevision
}

const (
	readCanvasTool       = "ogc_read_canvas"
	proposeEditsTool     = "ogc_propose_edits"
	arrangeCanvasTool    = "ogc_arrange_canvas"
	createMediaTool      = "ogc_create_media"
	createMediaBatchTool = "ogc_create_media_batch"
)

// Previous revisions qualified each operation with a namespace. The operation
// may itself contain underscores. Only these exact pairs are valid.
type previousTool struct {
	namespace, operation, current string
}

func (t previousTool) wireName() string {
	return t.namespace + "_" + t.operation
}

var previousToolNames = [...]previousTool{
	{"canvas", "get_state", readCanvasTool},
	{"canvas", "apply_ops", proposeEditsTool},
	{"canvas", "arrange_nodes", arrangeCanvasTool},
	{"generate", "media_batch", createMediaBatchTool},
	{"generate", "media", createMediaTool},
}

// Only normalize an already-authorized call for dispatch or a stored receipt
// for interpretation. Authorization, transcript and input hashes use the wire name.
func currentToolName(name string) string {
	namespace, operation, ok := strings.Cut(name, "_")
	if !ok {
		return name
	}
	for _, tool := range previousToolNames {
		if namespace == tool.namespace && operation == tool.operation {
			return tool.current
		}
	}
	return name
}

// Only for built-in definitions and guidance, never user text or frozen skill files.
func (s snapshot) builtInText(text string) string {
	if usesPreviousToolNames(s.RuntimeRevision) {
		for _, tool := range previousToolNames {
			text = strings.ReplaceAll(text, tool.current, tool.wireName())
		}
	}
	return text
}
