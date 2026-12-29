package plugins

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"slices"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/integrations/feishu"
)

type Feishu struct{ Service *feishu.Service }

func (f Feishu) Definition() Definition {
	return Definition{ID: "feishu", Name: "飞书", Revision: "feishu-v1", Kind: "builtin",
		Instructions: feishuInstructions, Tools: feishuTools(), ConnectionPath: "/api/v1/integrations/feishu"}
}
func (f Feishu) Connection(tx *gorm.DB, user string) (Connection, error) {
	if f.Service == nil {
		return Connection{State: "unavailable", Capabilities: []string{}}, nil
	}
	state, generation, err := f.Service.AgentGrant(tx, user)
	return Connection{State: state.State, DisplayName: state.DisplayName,
		Capabilities: state.Capabilities, Generation: generation}, err
}
func (f Feishu) Available(tool Tool, capabilities []string) bool {
	switch tool.Name {
	case "feishu_connection":
		return true
	case "feishu_read_document":
		return slices.Contains(capabilities, "read_docx_link") || slices.Contains(capabilities, "read_wiki_docx_link")
	case "feishu_search_documents":
		return slices.Contains(capabilities, "search_documents")
	case "feishu_list_files":
		return slices.Contains(capabilities, "browse_files")
	}
	return false
}
func decode(data json.RawMessage, out any) error {
	if len(bytes.TrimSpace(data)) == 0 || bytes.TrimSpace(data)[0] != '{' {
		return ErrInvalid
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if decoder.Decode(out) != nil {
		return ErrInvalid
	}
	if decoder.Decode(&struct{}{}) != io.EOF {
		return ErrInvalid
	}
	return nil
}
func (f Feishu) Execute(ctx context.Context, user string, binding Binding, name string,
	args json.RawMessage) (any, error) {
	if f.Service == nil {
		return nil, ErrUnavailable
	}
	ctx = feishu.BindAgentGrant(ctx, binding.GrantGeneration, binding.Capabilities)
	switch name {
	case "feishu_connection":
		if err := decode(args, &struct{}{}); err != nil {
			return nil, err
		}
		return f.Service.Status(ctx, user)
	case "feishu_read_document":
		var input struct {
			URL string `json:"url"`
		}
		if err := decode(args, &input); err != nil {
			return nil, err
		}
		if input.URL == "" || len(input.URL) > 2048 {
			return nil, ErrInvalid
		}
		return f.Service.ReadForAgent(ctx, user, input.URL)
	case "feishu_search_documents":
		var input struct {
			Query  string `json:"query"`
			Offset int    `json:"offset"`
		}
		if err := decode(args, &input); err != nil {
			return nil, err
		}
		return f.Service.SearchDocuments(ctx, user, input.Query, input.Offset)
	case "feishu_list_files":
		var input struct {
			FolderToken string `json:"folderToken"`
			PageToken   string `json:"pageToken"`
			Offset      int    `json:"offset"`
		}
		if err := decode(args, &input); err != nil {
			return nil, err
		}
		return f.Service.ListFiles(ctx, user, input.FolderToken, input.PageToken, input.Offset)
	}
	return nil, ErrTool
}
func (f Feishu) Test(ctx context.Context, user string) error {
	if f.Service == nil {
		return ErrUnavailable
	}
	return f.Service.TestConnection(ctx, user)
}

// ErrorCode publishes only known errors, never raw database/provider errors.
func ErrorCode(err error) string {
	if err == nil {
		return ""
	}
	known := []error{ErrInvalid, ErrConflict, ErrNotFound, ErrDisabled, ErrChanged, ErrTool, ErrUnavailable,
		feishu.ErrUnavailable, feishu.ErrInvalid, feishu.ErrAuthorization, feishu.ErrConflict,
		feishu.ErrBusy, feishu.ErrPermission, feishu.ErrUnsupported, feishu.ErrDocumentChanged,
		feishu.ErrScope, feishu.ErrCapability, feishu.ErrAccount, assets.ErrFileTooLarge, assets.ErrFileNoText}
	for _, item := range known {
		if errors.Is(err, item) {
			return item.Error()
		}
	}
	return "plugin_unavailable"
}
