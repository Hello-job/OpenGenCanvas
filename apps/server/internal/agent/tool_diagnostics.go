package agent

import (
	"encoding/json"
	"fmt"
	"slices"
	"strconv"
	"strings"
)

// Runtime diagnostics contain schema locations only. Messages are generated from
// the server-owned schema, never copied from validator exceptions or arguments.
type toolIssueRef struct {
	Path  string `json:"path"`
	Rule  string `json:"rule"`
	Field string `json:"field,omitempty"`
}
type toolIssue struct {
	Path    string `json:"path"`
	Rule    string `json:"rule"`
	Message string `json:"message"`
}

// Maximum serialized response for general Agent tools, including content and details.
const toolResultMaxBytes = 256 * 1024

func toolErrorDetails(code string, issues []toolIssue, hint string) map[string]any {
	return map[string]any{"error": code, "issues": issues, "recoveryHint": hint}
}

func schemaIssueLocation(schema map[string]any, path string) (map[string]any, bool) {
	if path == "" {
		return schema, true
	}
	if len(path) > 256 || !strings.HasPrefix(path, "/") {
		return nil, false
	}
	current := schema
	for _, part := range strings.Split(path[1:], "/") {
		var next any
		if current["type"] == "array" {
			index, err := strconv.Atoi(part)
			if err != nil || index < 0 || index > 10000 || strconv.Itoa(index) != part {
				return nil, false
			}
			next = current["items"]
		} else {
			properties, ok := current["properties"].(map[string]any)
			if !ok {
				return nil, false
			}
			next = properties[part]
		}
		var ok bool
		current, ok = next.(map[string]any)
		if !ok {
			return nil, false
		}
	}
	return current, true
}

func schemaIssueMessage(schema map[string]any, rule string) string {
	switch rule {
	case "type":
		return fmt.Sprintf("字段类型必须为 %v", schema["type"])
	case "required":
		return "必须提供字段：" + string(raw(schema["required"]))
	case "additionalProperties":
		return "包含未定义字段，请按工具契约传入参数"
	case "enum":
		return "字段值必须选自 " + string(raw(schema["enum"]))
	case "minLength":
		return fmt.Sprintf("字段至少需要 %v 个字符", schema[rule])
	case "maxLength":
		return fmt.Sprintf("字段不能超过 %v 个字符", schema[rule])
	case "minItems":
		return fmt.Sprintf("列表至少需要 %v 项", schema[rule])
	case "maxItems":
		return fmt.Sprintf("列表不能超过 %v 项", schema[rule])
	case "minimum":
		return fmt.Sprintf("数值不能小于 %v", schema[rule])
	case "maximum":
		return fmt.Sprintf("数值不能大于 %v", schema[rule])
	case "pattern":
		return "字段格式必须满足 " + fmt.Sprint(schema["pattern"])
	case "uniqueItems":
		return "列表不能包含重复项"
	case "anyOf":
		return "新建任务须提供 title，状态只能为 pending 或 in_progress；更新须提供 taskId"
	default:
		return ""
	}
}

func toolRepairHint(name string) string {
	if name == "update_todo_list" {
		return "先读取 get_todo_list。新建项省略 taskId；依赖使用创建后返回的真实 ID，不能使用 T1、TBD 或序号。" +
			"taskId 放在 changes 的各项中。草稿独立保存，可关联本会话已有草稿；完成任务前核对实际结果，不要重新生成媒体。"
	}
	return "按字段约束修正参数；不要重发结果未知的生成请求。"
}

func schemaToolIssues(def toolDefinition, refs []toolIssueRef) []toolIssue {
	issues := []toolIssue{}
	for _, ref := range refs {
		if len(issues) == 8 {
			break
		}
		schema, ok := schemaIssueLocation(def.Parameters, ref.Path)
		if !ok {
			continue
		}
		if _, exists := schema[ref.Rule]; !exists {
			continue
		}
		if ref.Rule == "anyOf" && def.Name != "update_todo_list" {
			continue
		}
		if ref.Rule == "required" && ref.Field != "" {
			required, _ := schema["required"].([]string)
			if slices.Contains(required, ref.Field) {
				issues = append(issues, toolIssue{Path: ref.Path + "/" + ref.Field,
					Rule: ref.Rule, Message: "缺少必填字段 " + ref.Field})
			}
			continue
		}
		message := schemaIssueMessage(schema, ref.Rule)
		if message == "" {
			continue
		}
		if strings.Contains(ref.Path, "/dependsOn/") {
			message = "依赖必须使用当前会话已创建任务的真实 ID；先创建任务取得 ID，再设置依赖"
		}
		issues = append(issues, toolIssue{Path: ref.Path, Rule: ref.Rule, Message: message})
	}
	return issues
}

func toolResult(code string, value any) json.RawMessage {
	if code != "" && value == nil {
		value = map[string]any{"error": code}
	}
	return raw(map[string]any{
		"content": []any{map[string]any{"type": "text", "text": string(raw(value))}},
		"details": value, "isError": code != "",
	})
}
