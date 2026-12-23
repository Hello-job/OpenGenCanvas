package feishu

import (
	"context"
	"net/http"
	"strings"
	"unicode/utf8"
)

func (s *Service) SearchDocuments(ctx context.Context, user, query string, offset int) (FilePage, error) {
	query = strings.TrimSpace(query)
	if query == "" || len(query) > 256 || !utf8.ValidString(query) || strings.ContainsRune(query, 0) ||
		offset < 0 || offset >= 200 {
		return FilePage{}, ErrInvalid
	}
	row, token, err := s.discoveryGrant(ctx, user, "search_documents", SearchScope, MetadataScope)
	if err != nil {
		return FilePage{}, err
	}
	var response struct {
		Code int `json:"code"`
		Data struct {
			Items []struct {
				Token string `json:"docs_token"`
				Type  string `json:"docs_type"`
				Title string `json:"title"`
			} `json:"docs_entities"`
			HasMore bool `json:"has_more"`
		} `json:"data"`
	}
	count := min(discoveryPageSize, 200-offset)
	err = s.request(ctx, http.MethodPost, apiOrigin+"/open-apis/suite/docs-api/search/object", token.AccessToken,
		map[string]any{"search_key": query, "count": count, "offset": offset}, &response)
	if err == nil {
		err = providerError(response.Code)
	}
	if err != nil {
		return s.finishDiscovery(ctx, row, FilePage{}, err)
	}
	if len(response.Data.Items) > count {
		return FilePage{}, ErrProvider
	}
	page := FilePage{Items: []FileEntry{}, HasMore: response.Data.HasMore}
	for _, item := range response.Data.Items {
		entry, err := normalizeEntry(FileEntry{Token: item.Token, Type: item.Type, Title: item.Title})
		if err != nil {
			return FilePage{}, err
		}
		page.Items = append(page.Items, entry)
	}
	if page.HasMore {
		next := offset + len(page.Items)
		if next == offset {
			return FilePage{}, ErrProvider
		}
		if next < 200 {
			page.NextOffset = &next
		} else {
			page.SearchLimitReached = true
		}
	}
	err = s.searchURLs(ctx, token.AccessToken, page.Items)
	return s.finishDiscovery(ctx, row, page, err)
}

// Metadata returns the real tenant URL. Never invent a tenant hostname from a document token.
func (s *Service) searchURLs(ctx context.Context, token string, entries []FileEntry) error {
	for start := 0; start < len(entries); start += 10 {
		end := min(start+10, len(entries))
		docs := []map[string]string{}
		for _, entry := range entries[start:end] {
			docs = append(docs, map[string]string{"doc_token": entry.Token, "doc_type": entry.Type})
		}
		var response struct {
			Code int `json:"code"`
			Data struct {
				Metas []struct {
					Token string `json:"doc_token"`
					Type  string `json:"doc_type"`
					URL   string `json:"url"`
				} `json:"metas"`
			} `json:"data"`
		}
		err := s.request(ctx, http.MethodPost, apiOrigin+"/open-apis/drive/v1/metas/batch_query", token,
			map[string]any{"request_docs": docs, "with_url": true}, &response)
		if err != nil {
			return err
		}
		if err := providerError(response.Code); err != nil {
			return err
		}
		for i := start; i < end; i++ {
			entries[i].MetadataUnavailable = true
			for _, meta := range response.Data.Metas {
				if meta.Token != entries[i].Token || meta.Type != entries[i].Type || meta.URL == "" {
					continue
				}
				entries[i].URL, entries[i].MetadataUnavailable = meta.URL, false
				entry, err := normalizeEntry(entries[i])
				if err != nil {
					return err
				}
				entries[i] = entry
				break
			}
		}
	}
	return nil
}
