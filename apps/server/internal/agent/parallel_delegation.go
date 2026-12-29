package agent

import (
	"encoding/json"
	"errors"

	"gorm.io/gorm"
)

type assignment struct {
	role, key, brief string
	create           func(*gorm.DB) (Delegation, error)
}

// Only the committed, adjacent pair may be scheduled. A runtime hint cannot
// inject arguments, cross a tool barrier or start another model turn.
func adjacentProposal(a assistantMessage, request rpc) (block, bool) {
	if a.StopReason != "toolUse" || request.CallID == request.ParallelCallID {
		return block{}, false
	}
	found := false
	for _, b := range a.Content {
		if b.Type != "toolCall" {
			continue
		}
		if found {
			return b, b.ID == request.ParallelCallID && b.Name == request.Name
		}
		found = b.ID == request.CallID && b.Name == request.Name && sameToolArguments(b.Arguments, request.Arguments)
	}
	return block{}, false
}

var errSerialDelegation = errors.New("serial delegation required")

// Prepare both independent, private drafts and both River jobs atomically.
// On resume Pi consumes the original two tool receipts in transcript order.
func (s *Service) dispatchPair(tx *gorm.DB, rid string, request rpc) (bool, error) {
	plan := s.creativeAssignment
	switch request.Name {
	case "delegate_short_drama":
	case "delegate_image_direction":
		plan = s.imageAssignment
	default:
		return false, nil
	}
	r, first, err := s.prepareTool(tx, rid, request.CallID, request.Name, request.Arguments)
	if err != nil || first.Outcome != "pending" || r.ParentRunID != nil {
		return false, err
	}
	msg, err := lastAssistant(tx, rid)
	if err != nil {
		return false, err
	}
	var a assistantMessage
	if err = json.Unmarshal(msg.Content, &a); err != nil {
		return false, err
	}
	next, ok := adjacentProposal(a, request)
	if !ok {
		return false, nil
	}
	left, right := plan(r, first, request.Arguments), plan(r, Step{}, next.Arguments)
	if left.create == nil || right.create == nil || left.role == right.role {
		return false, nil
	}
	// A replay, including a repeated brief under another call ID, takes the
	// normal single-call path. Never queue replacements or retry a failed child.
	var existing int64
	if err = tx.Model(&Delegation{}).Where("parent_run_id=? AND (step_id=? OR input_hash IN ?)",
		rid, first.ID, []string{left.key, right.key}).Count(&existing).Error; err != nil || existing != 0 {
		return false, err
	}
	err = tx.Transaction(func(pair *gorm.DB) error {
		parent, second, err := s.prepareTool(pair, rid, next.ID, next.Name, next.Arguments)
		if err != nil {
			return err
		}
		if second.Outcome != "pending" {
			return errSerialDelegation
		}
		ids := make([]string, 0, 2)
		for _, item := range []assignment{left, plan(parent, second, next.Arguments)} {
			d, err := item.create(pair)
			if err != nil {
				// Let the serial executor report the individual validation error.
				if _, _, fatal := delegationToolError(err); fatal == nil {
					return errSerialDelegation
				}
				return err
			}
			ids = append(ids, d.ID)
		}
		return s.pauseRun(pair, &parent, "waiting_external", "delegation", first.ID, ids)
	})
	if errors.Is(err, errSerialDelegation) {
		return false, nil
	}
	return err == nil, err
}
