package agent

import (
	"context"
	"encoding/json"
	"errors"

	"gorm.io/gorm"
)

func (s *Service) runtimeTool(ctx context.Context, rid string, request rpc) (json.RawMessage, error) {
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return s.startTool(tx, rid, request.CallID, request.Name, request.Arguments)
	})
	if err != nil {
		return nil, err
	}
	if request.Name == "code_run" || request.Name == "code_runtime" {
		return s.runCodeTool(ctx, rid, request)
	}
	if skillRuntimeTool(request.Name) {
		return s.runSkillRuntimeTool(ctx, rid, request)
	}
	if s.pluginService().Handles(request.Name) {
		return s.runIntegrationTool(ctx, rid, request)
	}
	var result json.RawMessage
	paused := false
	err = s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var err error
		if request.ParallelCallID != "" {
			paused, err = s.dispatchPair(tx, rid, request)
			if err != nil || paused {
				return err
			}
		}
		result, err = s.tool(tx, rid, request.CallID, request.Name, request.Arguments)
		if errors.Is(err, errPaused) {
			paused = true
			return nil
		}
		return err
	})
	if err != nil {
		return nil, err
	}
	if paused {
		return nil, errPaused
	}
	return s.awaitCanvasTool(ctx, rid, request.CallID, request.Name, result)
}
