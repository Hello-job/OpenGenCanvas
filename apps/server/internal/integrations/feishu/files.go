package feishu

import (
	"context"
	"net/http"
	"net/url"
	"strconv"
)

// ListFiles lists one folder, never recursively. Root results are paged locally because Feishu's root API is unpaged.
func (s *Service) ListFiles(ctx context.Context, user, folder, cursor string, offset int) (FilePage, error) {
	if len(cursor) > 2048 || offset < 0 || offset > 100000 ||
		(folder != "" && (!validToken(folder) || offset != 0)) || (folder == "" && cursor != "") {
		return FilePage{}, ErrInvalid
	}
	row, token, err := s.discoveryGrant(ctx, user, "browse_files", BrowseScope)
	if err != nil {
		return FilePage{}, err
	}
	query := url.Values{"page_size": {strconv.Itoa(discoveryPageSize)},
		"order_by": {"EditedTime"}, "direction": {"DESC"}}
	if folder != "" {
		query.Set("folder_token", folder)
		query.Set("page_token", cursor)
	}
	var response struct {
		Code int `json:"code"`
		Data struct {
			Files []struct {
				Token string `json:"token"`
				Name  string `json:"name"`
				Type  string `json:"type"`
				URL   string `json:"url"`
			} `json:"files"`
			HasMore bool   `json:"has_more"`
			Cursor  string `json:"next_page_token"`
		} `json:"data"`
	}
	err = s.request(ctx, http.MethodGet, apiOrigin+"/open-apis/drive/v1/files?"+query.Encode(),
		token.AccessToken, nil, &response)
	if err == nil {
		err = providerError(response.Code)
	}
	if err != nil {
		return s.finishDiscovery(ctx, row, FilePage{}, err)
	}
	page := FilePage{Items: []FileEntry{}, HasMore: response.Data.HasMore, NextPageToken: response.Data.Cursor}
	items := response.Data.Files
	if folder == "" {
		start := min(offset, len(items))
		end := min(start+discoveryPageSize, len(items))
		page.HasMore, page.NextPageToken = end < len(items), ""
		if page.HasMore {
			page.NextOffset = &end
		}
		items = items[start:end]
	} else if len(items) > discoveryPageSize || len(page.NextPageToken) > 2048 ||
		page.HasMore && (page.NextPageToken == "" || page.NextPageToken == cursor) {
		return FilePage{}, ErrProvider
	}
	for _, item := range items {
		entry, err := normalizeEntry(FileEntry{Token: item.Token, Type: item.Type, Title: item.Name, URL: item.URL})
		if err != nil {
			return FilePage{}, err
		}
		page.Items = append(page.Items, entry)
	}
	return s.finishDiscovery(ctx, row, page, nil)
}
