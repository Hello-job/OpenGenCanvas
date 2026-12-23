package feishu

import (
	"context"
	"errors"
	"net/url"
	"slices"
	"strings"
	"unicode/utf8"
)

const discoveryPageSize = 20

// FileEntry describes a result, not a grant to read or modify its content.
type FileEntry struct {
	Token               string `json:"token"`
	Type                string `json:"type"`
	Title               string `json:"title"`
	URL                 string `json:"url,omitempty"`
	Readable            bool   `json:"readable"`
	MetadataUnavailable bool   `json:"metadataUnavailable,omitempty"`
}

type FilePage struct {
	Items              []FileEntry `json:"items"`
	HasMore            bool        `json:"hasMore"`
	NextPageToken      string      `json:"nextPageToken,omitempty"`
	NextOffset         *int        `json:"nextOffset,omitempty"`
	SearchLimitReached bool        `json:"searchLimitReached,omitempty"`
	Untrusted          bool        `json:"untrusted"`
}

func (s *Service) discoveryGrant(ctx context.Context, user, capability string, scopes ...string) (
	connection, tokenResponse, error) {
	if err := s.agentAccount(ctx, user); err != nil {
		return connection{}, tokenResponse{}, err
	}
	row, token, err := s.access(ctx, user, capability)
	if err == nil && !containsScopes(token.Scope, scopes...) {
		err = ErrScope
	}
	return row, token, err
}

func (s *Service) finishDiscovery(ctx context.Context, row connection, page FilePage, cause error) (FilePage, error) {
	if cause != nil {
		if errors.Is(cause, ErrAuthorization) {
			_ = s.invalidate(ctx, row)
		}
		return FilePage{}, cause
	}
	if err := s.checkAgentGrant(ctx, row); err != nil {
		return FilePage{}, err
	}
	permitted := permittedCapabilities(row)
	if bound, ok := ctx.Value(grantKey{}).(boundGrant); ok {
		permitted = slices.DeleteFunc(permitted, func(capability string) bool {
			return !slices.Contains(bound.Capabilities, capability)
		})
	}
	for i := range page.Items {
		capability := "read_docx_link"
		if page.Items[i].Type == "wiki" {
			capability = "read_wiki_docx_link"
		}
		page.Items[i].Readable = page.Items[i].Readable && slices.Contains(permitted, capability)
	}
	page.Untrusted = true
	return page, nil
}

func normalizeEntry(entry FileEntry) (FileEntry, error) {
	if !validToken(entry.Token) || len(entry.Type) > 32 || entry.Type == "" ||
		len(entry.Title) > 1024 || !utf8.ValidString(entry.Title) || strings.ContainsRune(entry.Title, 0) {
		return FileEntry{}, ErrProvider
	}
	entry.Readable = false
	if entry.URL == "" {
		return entry, nil
	}
	u, err := url.Parse(entry.URL)
	if err != nil || len(entry.URL) > 2048 || u.Scheme != "https" || u.User != nil || u.Port() != "" ||
		(u.Hostname() != "feishu.cn" && !strings.HasSuffix(u.Hostname(), ".feishu.cn")) {
		return FileEntry{}, ErrProvider
	}
	u.RawQuery, u.Fragment = "", ""
	entry.URL = u.String()
	if link, err := parseLink(entry.URL); err == nil && link.Token == entry.Token {
		entry.Readable = true
		entry.Type = link.Kind
	}
	return entry, nil
}
