package agent

import (
	"encoding/json"
	"fmt"

	"opengencanvas.local/server/internal/studio"
)

type studioPatch struct {
	Collection string                     `json:"collection"`
	Action     string                     `json:"action"`
	ID         string                     `json:"id"`
	Changes    map[string]json.RawMessage `json:"changes"`
}

// Patches are applied to the exact read baseline and only prepare a proposal.
// The editor merges that proposal with edits made after the read.
func patchStudioDocument(base studio.Document, input string) (studio.Document, error) {
	var envelope struct {
		Operations []studioPatch `json:"operations"`
	}
	if len(input) > 60000 || decodeArgs([]byte(input), &envelope) != nil || len(envelope.Operations) == 0 || len(envelope.Operations) > 128 {
		return base, ErrInvalid
	}
	var document map[string]json.RawMessage
	if e := json.Unmarshal(raw(base), &document); e != nil {
		return base, e
	}
	for _, op := range envelope.Operations {
		if op.Collection != "entities" && op.Collection != "overrides" && op.Collection != "paths" && op.Collection != "shots" && op.Collection != "actorTracks" {
			return base, ErrInvalid
		}
		if !studioContextID.MatchString(op.ID) || (op.Action != "upsert" && op.Action != "delete") || op.Changes["id"] != nil || op.Action == "delete" && len(op.Changes) != 0 {
			return base, ErrInvalid
		}
		var items []map[string]json.RawMessage
		if e := json.Unmarshal(collectionOrEmpty(document[op.Collection]), &items); e != nil {
			return base, e
		}
		index := -1
		for i, item := range items {
			var id string
			_ = json.Unmarshal(item["id"], &id)
			if id == op.ID {
				index = i
				break
			}
		}
		if op.Action == "delete" {
			if index >= 0 {
				items = append(items[:index], items[index+1:]...)
			}
		} else {
			if len(op.Changes) == 0 {
				return base, ErrInvalid
			}
			if index < 0 {
				items = append(items, map[string]json.RawMessage{"id": raw(op.ID)})
				index = len(items) - 1
			}
			for key, value := range op.Changes {
				if string(value) == "null" {
					delete(items[index], key)
				} else {
					items[index][key] = value
				}
			}
		}
		document[op.Collection] = raw(items)
	}
	var out studio.Document
	if e := decodeArgs(raw(document), &out); e != nil {
		return base, fmt.Errorf("invalid studio patch: %w", ErrInvalid)
	}
	if studio.Validate(out) != nil {
		return base, ErrInvalid
	}
	return out, nil
}

func collectionOrEmpty(value json.RawMessage) json.RawMessage {
	if len(value) == 0 {
		return json.RawMessage("[]")
	}
	return value
}
