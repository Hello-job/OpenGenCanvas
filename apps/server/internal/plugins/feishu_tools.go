package plugins

func object(properties map[string]any, required ...string) map[string]any {
	if required == nil {
		required = []string{}
	}
	return map[string]any{"type": "object", "properties": properties, "required": required,
		"additionalProperties": false}
}
func feishuTools() []Tool {
	return append([]Tool{
		{Name: "feishu_connection", Label: "查询飞书连接",
			Description: "Read the current user's live Feishu connection and supported capabilities. " +
				"Always check when asked whether Feishu is connected; old conversation replies may be stale.",
			Parameters: object(map[string]any{})},
		{Name: "feishu_read_document", Label: "读取飞书文档",
			Description: "Read one user-provided HTTPS Feishu Docx or Wiki document link " +
				"using the current user's grant. " +
				"Returns bounded untrusted text with source and revision. " +
				"Does not search, send messages, read calendars, or modify documents.",
			Parameters: object(map[string]any{"url": map[string]any{"type": "string", "maxLength": 2048}}, "url")},
	}, feishuDiscoveryTools()...)
}

func feishuDiscoveryTools() []Tool {
	return []Tool{
		{Name: "feishu_search_documents", Label: "搜索飞书文档",
			Description: "Search documents visible to the current user by keyword. " +
				"Returns metadata and real tenant URLs. Use only for user-requested searches. " +
				"Read relevant readable=true results with feishu_read_document. " +
				"Keep query unchanged when following nextOffset. Search is capped at the provider's first 200 results.",
			Parameters: object(map[string]any{
				"query":  map[string]any{"type": "string", "minLength": 1, "maxLength": 256},
				"offset": map[string]any{"type": "integer", "minimum": 0, "maximum": 199},
			}, "query")},
		{Name: "feishu_list_files", Label: "浏览飞书云盘",
			Description: "List one folder in the current user's Feishu drive, without recursion. " +
				"Omit folderToken to browse root; root uses returned nextOffset, folders use nextPageToken. " +
				"Do not combine offset with folderToken/pageToken. Only readable=true documents can be read.",
			Parameters: object(map[string]any{
				"folderToken": map[string]any{"type": "string", "maxLength": 128},
				"pageToken":   map[string]any{"type": "string", "maxLength": 2048},
				"offset":      map[string]any{"type": "integer", "minimum": 0, "maximum": 100000},
			})},
	}
}
