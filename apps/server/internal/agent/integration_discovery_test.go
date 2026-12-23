package agent

import (
	"encoding/json"
	"fmt"
	"net/http"
)

// Only this test fixture simulates provider responses; all discovery auth and transactions stay real.
func feishuDiscoveryFixture(req *http.Request) (map[string]any, error) {
	if req.Header.Get("Authorization") != "Bearer private-access" || req.URL.Host != "open.feishu.cn" {
		return nil, fmt.Errorf("discovery did not use fixed origin/user identity")
	}
	body := map[string]any{"code": 0}
	switch req.URL.Path {
	case "/open-apis/suite/docs-api/search/object":
		var input struct {
			Query  string `json:"search_key"`
			Count  int    `json:"count"`
			Offset int    `json:"offset"`
		}
		if err := json.NewDecoder(req.Body).Decode(&input); err != nil {
			return nil, err
		}
		if input.Query != "万圣节" || input.Count != min(20, 200-input.Offset) {
			return nil, fmt.Errorf("search input mismatch")
		}
		items := []map[string]string{{"docs_token": "document123", "docs_type": "docx", "title": "万圣节参考"},
			{"docs_token": "spreadsheet123", "docs_type": "sheet", "title": "不可读的表格"}}
		if input.Offset == 2 {
			items = []map[string]string{{"docs_token": "second123", "docs_type": "docx", "title": "第二页"}}
		}
		if input.Offset == 190 {
			items = []map[string]string{}
			for i := 0; i < 10; i++ {
				items = append(items, map[string]string{"docs_token": fmt.Sprintf("document%03d", i),
					"docs_type": "docx", "title": "最后一页"})
			}
		}
		body["data"] = map[string]any{"docs_entities": items, "has_more": input.Offset != 2}
	case "/open-apis/drive/v1/metas/batch_query":
		var input struct {
			Docs []struct {
				Token string `json:"doc_token"`
				Type  string `json:"doc_type"`
			} `json:"request_docs"`
			WithURL bool `json:"with_url"`
		}
		if err := json.NewDecoder(req.Body).Decode(&input); err != nil {
			return nil, err
		}
		if !input.WithURL || len(input.Docs) > 10 {
			return nil, fmt.Errorf("metadata batch contract mismatch")
		}
		metas := []map[string]string{}
		for _, doc := range input.Docs {
			if doc.Type == "sheet" {
				continue // A per-file metadata permission error must not fabricate a readable URL.
			}
			metas = append(metas, map[string]string{"doc_token": doc.Token, "doc_type": doc.Type,
				"url": "https://tenant.feishu.cn/docx/" + doc.Token + "?privateQuery=redacted"})
		}
		body["data"] = map[string]any{"metas": metas,
			"failed_list": []map[string]any{{"token": "spreadsheet123", "code": 970005}}}
	case "/open-apis/drive/v1/files":
		query := req.URL.Query()
		if query.Get("folder_token") == "forbidden123" {
			return map[string]any{"code": 1061004}, nil
		}
		files := []map[string]string{}
		data := map[string]any{"has_more": false}
		if query.Get("folder_token") == "" {
			for i := 0; i < 25; i++ {
				token := fmt.Sprintf("document%03d", i)
				files = append(files, map[string]string{"token": token, "type": "docx", "name": "云盘文档",
					"url": "https://tenant.feishu.cn/docx/" + token})
			}
			files[0] = map[string]string{"token": "folder123", "type": "folder", "name": "子目录"}
		} else if query.Get("page_token") == "" {
			files = append(files, map[string]string{"token": "document123", "type": "docx", "name": "第一页",
				"url": "https://tenant.feishu.cn/docx/document123"})
			data["has_more"], data["next_page_token"] = true, "next+token"
		} else if query.Get("page_token") == "next+token" {
			files = append(files, map[string]string{"token": "last12345", "type": "file", "name": "PDF.pdf"})
		} else {
			return nil, fmt.Errorf("folder cursor changed")
		}
		data["files"] = files
		body["data"] = data
	default:
		return nil, fmt.Errorf("unexpected discovery endpoint")
	}
	return body, nil
}
