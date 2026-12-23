package agent

import (
	"encoding/json"
	"errors"
	"fmt"
)

type todoValidationError struct {
	code  string
	issue toolIssue
}

func (e *todoValidationError) Error() string { return e.code }
func todoFieldFailure(code, path, message string) error {
	return &todoValidationError{code: code, issue: toolIssue{Path: path, Rule: code, Message: message}}
}

func todoFailureDetails(err error, prefix string) map[string]any {
	code := todoCode(err)
	var validation *todoValidationError
	if errors.As(err, &validation) {
		issue := validation.issue
		issue.Path = prefix + issue.Path
		return toolErrorDetails(code, []toolIssue{issue}, toolRepairHint("update_todo_list"))
	}
	messages := map[string]string{
		"todo_artifact_required":     "此任务明确要求草稿，请关联本会话已保存的草稿",
		"todo_artifact_invalid":      "草稿不存在或不属于当前会话，请核对已保存的草稿 ID",
		"todo_dependency_invalid":    "依赖必须是当前会话已有的其他任务，且不能重复",
		"todo_dependency_cycle":      "任务依赖形成循环",
		"todo_dependency_incomplete": "依赖任务或关联的生成、画布保存尚未完成",
		"todo_already_active":        "已有任务进行中；先完成或明确暂停当前任务，再开始下一项",
		"todo_not_found":             "任务不存在；请从当前清单读取真实 taskId",
		"todo_position_invalid":      "任务位置必须从 0 连续排列且不能重复",
		"todo_limit":                 "任务清单不能超过 32 项",
		"invalid_tool_arguments":     "任务参数不符合约束，请核对创建与更新字段",
	}
	message := messages[code]
	if message == "" {
		message = "任务清单未更新，请重新读取当前状态"
	}
	return toolErrorDetails(code, []toolIssue{{Path: prefix, Rule: code, Message: message}},
		toolRepairHint("update_todo_list"))
}

func validateTodoUpdate(in todoUpdate) error {
	if in.ExpectedRevision == nil || *in.ExpectedRevision < 0 {
		return todoFieldFailure("invalid_tool_arguments", "/expectedRevision", "必须提供读取到的清单版本，且不能为负数")
	}
	if !validTodoText(in.Reason, 500) {
		return todoFieldFailure("invalid_tool_arguments", "/reason", "更新原因不能为空，且不能超过 500 个 UTF-8 字节")
	}
	if len(in.Changes) == 0 || len(in.Changes) > maxTodos {
		return todoFieldFailure("invalid_tool_arguments", "/changes", "一次更新必须包含 1–32 项修改")
	}
	return nil
}

func transitionTodo(item *Todo, oldStatus string, r Run) error {
	switch item.Status {
	case "pending", "in_progress", "completed", "blocked", "failed", "cancelled", "skipped":
	default:
		return todoFieldFailure("invalid_tool_arguments", "/status", "任务状态不在允许范围内")
	}
	if item.Status != oldStatus {
		if oldStatus == "completed" || oldStatus == "skipped" {
			return todoFieldFailure("todo_invalid_transition", "/status", "已完成或已跳过的任务不能重新打开，请新建任务")
		}
		if item.Status == "completed" && oldStatus != "in_progress" {
			return todoFieldFailure("todo_invalid_transition", "/status",
				fmt.Sprintf("任务当前为 %s；完成前必须先进入 in_progress，并核对实际结果", oldStatus))
		}
	}
	if item.Status == "in_progress" && oldStatus == item.Status &&
		(item.ActiveRunID == nil || *item.ActiveRunID != r.ID) {
		return todoFailure("todo_already_active")
	}
	if item.Status != "pending" && item.Status != "in_progress" && item.Summary == "" {
		return todoFieldFailure("invalid_tool_arguments", "/summary", "完成、阻塞、失败、取消或跳过任务时必须提供结果或原因")
	}
	return nil
}

func decodeTodoUpdate(args json.RawMessage) (todoUpdate, error) {
	var in todoUpdate
	if decodeArgs(args, &in) != nil {
		return in, todoFieldFailure("invalid_tool_arguments", "", "参数结构错误；taskId 必须放在 changes 各项中")
	}
	return in, validateTodoUpdate(in)
}
