package agent

import (
	"encoding/json"

	"opengencanvas.local/server/internal/models"
)

// The run keeps the full receipt for recovery and the UI. Pi only needs the
// tool text and the identifiers required to inspect or reuse completed work.
func modelMediaToolResult(name string, original json.RawMessage) json.RawMessage {
	switch currentToolName(name) {
	case "list_available_models", createMediaTool, createMediaBatchTool, "wait_for_media", "get_media_result":
	default:
		return original
	}
	var message, details map[string]json.RawMessage
	if json.Unmarshal(original, &message) != nil || json.Unmarshal(message["details"], &details) != nil ||
		details == nil {
		return original
	}
	if name == "list_available_models" {
		// Earlier runs saved the entire public catalog (and the chat model) as
		// a discovery result. Project that receipt when replaying those runs.
		if _, legacy := details["chat"]; legacy {
			var catalog []models.PublicModel
			if json.Unmarshal(details["media"], &catalog) == nil {
				details = map[string]json.RawMessage{"media": raw(mediaModelSummaries(catalog, MediaOptions{}))}
			}
		}
	} else if len(details["id"]) != 0 {
		details = compactMediaRequest(details)
	} else {
		if len(details["request"]) != 0 {
			details["request"] = compactMediaObject(details["request"])
		}
		var requests []map[string]json.RawMessage
		if json.Unmarshal(details["requests"], &requests) == nil {
			for i, request := range requests {
				requests[i] = compactMediaRequest(request)
			}
			details["requests"] = raw(requests)
		}
	}
	message["content"] = raw([]block{{Type: "text", Text: string(raw(details))}})
	delete(message, "details")
	return raw(message)
}

func compactMediaObject(value json.RawMessage) json.RawMessage {
	var request map[string]json.RawMessage
	if json.Unmarshal(value, &request) != nil || request == nil {
		return value
	}
	return raw(compactMediaRequest(request))
}

func compactMediaRequest(request map[string]json.RawMessage) map[string]json.RawMessage {
	view := mediaReceiptFields(request, "id", "kind", "modelId", "modelName", "parameters", "status",
		"generationTaskId", "canvasId", "canvasNodeId", "canvasOperationId", "canvasResultState", "imageAcceptance")
	var task map[string]json.RawMessage
	if json.Unmarshal(request["generation"], &task) != nil || task == nil {
		return view
	}
	generation := mediaReceiptFields(task, "id", "status", "errorCode")
	if len(task["result"]) != 0 {
		generation["result"] = compactMediaAsset(task["result"])
	}
	for _, key := range []string{"outputs", "audioOutputs"} {
		var outputs []map[string]json.RawMessage
		if json.Unmarshal(task[key], &outputs) != nil {
			continue
		}
		for i, output := range outputs {
			view := mediaReceiptFields(output, "id", "index", "role", "name")
			if len(output["asset"]) != 0 {
				view["asset"] = compactMediaAsset(output["asset"])
			}
			outputs[i] = view
		}
		generation[key] = raw(outputs)
	}
	view["generation"] = raw(generation)
	return view
}

func compactMediaAsset(encoded json.RawMessage) json.RawMessage {
	var asset map[string]json.RawMessage
	if json.Unmarshal(encoded, &asset) != nil || asset == nil {
		return encoded
	}
	return raw(mediaReceiptFields(asset, "id", "contentType", "width", "height", "durationMs"))
}

func mediaReceiptFields(source map[string]json.RawMessage, fields ...string) map[string]json.RawMessage {
	view := make(map[string]json.RawMessage, len(fields))
	for _, field := range fields {
		if value, ok := source[field]; ok {
			view[field] = value
		}
	}
	return view
}
