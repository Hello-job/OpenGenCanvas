package agent

import (
	"encoding/json"
	"errors"
	"log/slog"
	"regexp"
	"strings"

	"github.com/santhosh-tekuri/jsonschema/v6"
)

var ErrToolSchema = errors.New("agent_tool_schema_invalid")

// The compiler embeds the standard meta-schema. Validate tool definitions as
// data, without loading any URLs or files referenced by a tool.
var toolMetaSchema = jsonschema.NewCompiler().MustCompile("https://json-schema.org/draft/2020-12/schema")
var toolNamePattern = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,64}$`)

// Validate the serialized parameters. A typed nil map in a Go interface is
// non-nil, but becomes null on the wire. Send exactly the bytes we checked.
func encodeExecutionTools(definitions []toolDefinition) (json.RawMessage, error) {
	tools := make([]any, 0, len(definitions))
	seen := make(map[string]bool, len(definitions))
	for i, tool := range definitions {
		if !toolNamePattern.MatchString(tool.Name) || seen[tool.Name] {
			slog.Error("invalid or duplicate agent tool name", "index", i)
			return nil, ErrToolSchema
		}
		seen[tool.Name] = true
		parameters, err := json.Marshal(tool.Parameters)
		if err != nil {
			slog.Error("cannot encode agent tool parameters", "tool", tool.Name)
			return nil, ErrToolSchema
		}
		var schema map[string]any
		if json.Unmarshal(parameters, &schema) != nil || schema["type"] != "object" {
			slog.Error("agent tool parameters must describe an object", "tool", tool.Name)
			return nil, ErrToolSchema
		}
		if err := toolMetaSchema.Validate(schema); err != nil {
			// Never log the schema, rejected values or provider payload.
			path := []string{"parameters"}
			if issue, ok := err.(*jsonschema.ValidationError); ok {
				for len(issue.Causes) > 0 {
					issue = issue.Causes[0]
				}
				path = append(path, issue.InstanceLocation...)
			}
			slog.Error("invalid agent tool schema", "tool", tool.Name, "path", strings.Join(path, "/"))
			return nil, ErrToolSchema
		}
		tools = append(tools, map[string]any{"type": "function", "function": map[string]any{
			"name": tool.Name, "description": tool.Description, "parameters": json.RawMessage(parameters),
		}})
	}
	return json.Marshal(tools)
}
