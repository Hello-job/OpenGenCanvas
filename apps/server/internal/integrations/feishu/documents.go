package feishu

import (
	"context"
	"encoding/hex"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/assets"
)

type documentLink struct{ Kind, Token, URL string }

func parseLink(raw string) (documentLink, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || len(raw) > 2048 || u.Scheme != "https" || u.User != nil || u.Port() != "" {
		return documentLink{}, ErrInvalid
	}
	host := strings.ToLower(u.Hostname())
	if host != "feishu.cn" && !strings.HasSuffix(host, ".feishu.cn") {
		return documentLink{}, ErrInvalid
	}
	parts := strings.Split(strings.Trim(u.Path, "/"), "/")
	if len(parts) != 2 || (parts[0] != "docx" && parts[0] != "wiki") || !validToken(parts[1]) {
		return documentLink{}, ErrInvalid
	}
	return documentLink{Kind: parts[0], Token: parts[1], URL: "https://" + host + "/" + parts[0] + "/" + parts[1]}, nil
}
func validToken(token string) bool {
	if len(token) < 8 || len(token) > 128 {
		return false
	}
	for _, c := range token {
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9') {
			return false
		}
	}
	return true
}

type document struct{ ID, Title, Revision, Content string }

func (s *Service) readDocument(ctx context.Context, link documentLink, token string) (document, error) {
	id := link.Token
	if link.Kind == "wiki" {
		var result struct {
			Code int `json:"code"`
			Data struct {
				Node struct {
					Token string `json:"obj_token"`
					Type  string `json:"obj_type"`
				} `json:"node"`
			} `json:"data"`
		}
		if err := s.request(ctx, http.MethodGet, apiOrigin+"/open-apis/wiki/v2/spaces/get_node?token="+
			url.QueryEscape(id), token, nil, &result); err != nil {
			return document{}, err
		}
		if err := providerError(result.Code); err != nil {
			return document{}, err
		}
		if result.Data.Node.Type != "docx" {
			return document{}, ErrUnsupported
		}
		id = result.Data.Node.Token
	}
	if !validToken(id) {
		return document{}, ErrProvider
	}
	before, err := s.metadata(ctx, id, token)
	if err != nil {
		return document{}, err
	}
	var raw struct {
		Code int `json:"code"`
		Data struct {
			Content string `json:"content"`
		} `json:"data"`
	}
	if err := s.request(ctx, http.MethodGet, apiOrigin+"/open-apis/docx/v1/documents/"+id+"/raw_content?lang=0",
		token, nil, &raw); err != nil {
		return document{}, err
	}
	if err := providerError(raw.Code); err != nil {
		return document{}, err
	}
	content := raw.Data.Content
	if len(content) > assets.FileTextLimit {
		return document{}, assets.ErrFileTooLarge
	}
	if strings.TrimSpace(content) == "" {
		return document{}, assets.ErrFileNoText
	}
	if !utf8.ValidString(content) || strings.ContainsRune(content, 0) {
		return document{}, ErrProvider
	}
	after, err := s.metadata(ctx, id, token)
	if err != nil {
		return document{}, err
	}
	if before.Revision != after.Revision || before.Title != after.Title {
		return document{}, ErrDocumentChanged
	}
	after.Content = content
	return after, nil
}

func (s *Service) metadata(ctx context.Context, id, token string) (document, error) {
	var result struct {
		Code int `json:"code"`
		Data struct {
			Document struct {
				ID       string `json:"document_id"`
				Title    string `json:"title"`
				Revision int64  `json:"revision_id"`
			} `json:"document"`
		} `json:"data"`
	}
	if err := s.request(ctx, http.MethodGet, apiOrigin+"/open-apis/docx/v1/documents/"+id,
		token, nil, &result); err != nil {
		return document{}, err
	}
	if err := providerError(result.Code); err != nil {
		return document{}, err
	}
	doc := result.Data.Document
	if doc.ID != id || doc.Revision < 1 || doc.Title == "" {
		return document{}, ErrProvider
	}
	return document{ID: id, Title: doc.Title, Revision: fmtRevision(doc.Revision)}, nil
}

func validRequestID(id string) bool {
	if len(id) != 36 || id[8] != '-' || id[13] != '-' || id[18] != '-' || id[23] != '-' {
		return false
	}
	_, err := hex.DecodeString(strings.ReplaceAll(id, "-", ""))
	return err == nil
}

type documentRequest struct {
	UserID       string `gorm:"primaryKey"`
	RequestID    string `gorm:"primaryKey"`
	CanonicalURL string
	FileID       string
	CreatedAt    time.Time
}

func (documentRequest) TableName() string { return "feishu_document_requests" }

func (s *Service) imported(ctx context.Context, user, id, canonical string) (assets.AgentFile, error) {
	var receipt documentRequest
	err := s.db.WithContext(ctx).First(&receipt, "user_id = ? AND request_id = ?", user, id).Error
	if err != nil {
		return assets.AgentFile{}, err
	}
	if receipt.CanonicalURL != canonical {
		return assets.AgentFile{}, assets.ErrConflict
	}
	return s.files.AgentFile(ctx, user, receipt.FileID)
}

func (s *Service) Import(ctx context.Context, user, session, requestID, rawURL string) (assets.AgentFile, error) {
	link, err := parseLink(rawURL)
	if err != nil || !validRequestID(requestID) {
		return assets.AgentFile{}, ErrInvalid
	}
	if file, err := s.imported(ctx, user, requestID, link.URL); !errors.Is(err, gorm.ErrRecordNotFound) {
		return file, err
	}
	row, token, err := s.documentAccess(ctx, user, link.Kind)
	if err != nil {
		return assets.AgentFile{}, err
	}
	doc, err := s.readDocument(ctx, link, token.AccessToken)
	if err != nil {
		if errors.Is(err, ErrAuthorization) {
			_ = s.invalidate(ctx, row)
		}
		return assets.AgentFile{}, err
	}
	return s.saveDocument(ctx, row, session, requestID, link, doc)
}

func (s *Service) saveDocument(ctx context.Context, row connection, session, requestID string,
	link documentLink, doc document) (assets.AgentFile, error) {
	var file assets.AgentFile
	err := s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := s.lockConnection(tx, row, session); e != nil {
			return e
		}
		local := *s
		local.db = tx
		files := *s.files
		files.DB = tx
		local.files = &files
		existing, e := local.imported(ctx, row.UserID, requestID, link.URL)
		if e == nil {
			file = existing
			return nil
		}
		if !errors.Is(e, gorm.ErrRecordNotFound) {
			return e
		}
		source := &assets.AgentFileSource{Provider: "feishu", URL: link.URL, DocumentID: doc.ID,
			Title: doc.Title, Revision: doc.Revision, ContentHash: digest(doc.Content), ReadAt: time.Now().UTC()}
		name := snapshotName(doc.Title)
		file, e = files.ImportAgentFile(ctx, row.UserID, requestID, name, []byte(doc.Content), source)
		if e != nil {
			return e
		}
		return tx.Create(&documentRequest{UserID: row.UserID, RequestID: requestID,
			CanonicalURL: link.URL, FileID: file.ID}).Error
	})
	return file, err
}
