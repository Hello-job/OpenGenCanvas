package agent

func todoChangeSchema() map[string]any {
	change := object(map[string]any{
		"taskId": map[string]any{"type": "string", "minLength": 36, "maxLength": 36,
			"description": "Omit to create; use a returned ID to update. Never invent IDs."},
		"title": map[string]any{"type": "string", "minLength": 1, "maxLength": 100},
		"status": map[string]any{"type": "string",
			"enum": []string{"pending", "in_progress", "completed", "blocked", "failed", "cancelled", "skipped"},
			"description": "New tasks: pending (default) or in_progress. Existing tasks must enter in_progress " +
				"before completed; pending cannot complete directly. completed/skipped cannot reopen."},
		"position": map[string]any{"type": "integer", "minimum": 0, "maximum": 31},
		"requiresArtifact": map[string]any{"type": "boolean",
			"description": "Optional completion condition, false by default. Set on creation only when a plan " +
				"milestone explicitly requires a saved draft. Immutable thereafter; use a draft from this session."},
		"dependsOn": map[string]any{"type": "array", "maxItems": 31, "uniqueItems": true,
			"items": map[string]any{"type": "string", "minLength": 36, "maxLength": 36},
			"description": "Only real IDs returned by get_todo_list or committed creation. Never use labels, " +
				"T1, TBD or indexes. Create tasks first, then set dependencies in a second update."},
		"summary": map[string]any{"type": "string", "maxLength": 1000,
			"description": "Public result or blocking reason, at most 1000 UTF-8 bytes. Required to complete a task."},
		"artifactId": map[string]any{"type": "string",
			"description": "Optional reference to an existing saved draft in this session, including earlier drafts. " +
				"Does not reassign the original save step or require a new save. " +
				"Empty string clears the reference."},
	})
	change["anyOf"] = []any{
		map[string]any{"required": []string{"title"}, "not": map[string]any{"required": []string{"taskId"}},
			"properties": map[string]any{"status": map[string]any{"enum": []string{"pending", "in_progress"}}}},
		map[string]any{"required": []string{"taskId"}},
	}
	return change
}

func todoDefinitions() []toolDefinition {
	return []toolDefinition{
		{"get_todo_list", "读取任务清单",
			"Read the current session's durable Todo list and revision. Read before updating or resuming; " +
				"prior conversation messages may be stale.", object(map[string]any{})},
		{"update_todo_list", "更新任务清单",
			"Atomically patch the session Todo list using expectedRevision. Omit taskId " +
				"to create tasks " +
				"(title required); status defaults to pending, or set in_progress to create and start. " +
				"No deletion; cancel/skip instead. Only one task may be in_progress; dependencies must complete " +
				"before starting. Complete a started task with a public summary; artifactId is optional unless " +
				"requiresArtifact was explicitly set. Draft saving is independent of tasks; existing session drafts " +
				"may be referenced. Never create completed tasks. taskId belongs inside each changes item. " +
				"This only records intent/status and never executes a task. On todo_revision_conflict read again, " +
				"do not blindly retry. Use only for complex work or an explicit user request for a checklist.",
			object(map[string]any{
				"expectedRevision": map[string]any{"type": "integer", "minimum": 0},
				"reason": map[string]any{"type": "string", "minLength": 1, "maxLength": 500,
					"description": "Nonempty reason, at most 500 UTF-8 bytes."},
				"changes": map[string]any{"type": "array", "minItems": 1, "maxItems": 32, "items": todoChangeSchema()},
			}, "expectedRevision", "reason", "changes")},
	}
}
