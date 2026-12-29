package feishu

import (
	"context"
	"errors"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/platform"
)

// DocumentSnapshot is bounded, untrusted reference data. It contains no authorization material.
type DocumentSnapshot struct {
	Content   string                 `json:"content"`
	Source    assets.AgentFileSource `json:"source"`
	Untrusted bool                   `json:"untrusted"`
}

// ReadForAgent accepts a server-resolved run owner, never an identity supplied by tool arguments.
// Provider I/O runs outside transactions. Rechecking the grant discards reads crossing a disconnect.
func (s *Service) ReadForAgent(ctx context.Context, user, rawURL string) (DocumentSnapshot, error) {
	link, err := parseLink(rawURL)
	if err != nil {
		return DocumentSnapshot{}, err
	}
	if err := s.agentAccount(ctx, user); err != nil {
		return DocumentSnapshot{}, err
	}
	row, token, err := s.documentAccess(ctx, user, link.Kind)
	if err != nil {
		return DocumentSnapshot{}, err
	}
	doc, err := s.readDocument(ctx, link, token.AccessToken)
	if err != nil {
		if errors.Is(err, ErrAuthorization) {
			_ = s.invalidate(ctx, row)
		}
		return DocumentSnapshot{}, err
	}
	if err := s.checkAgentGrant(ctx, row); err != nil {
		return DocumentSnapshot{}, err
	}
	return DocumentSnapshot{Content: doc.Content, Untrusted: true, Source: assets.AgentFileSource{
		Provider: "feishu", URL: link.URL, DocumentID: doc.ID, Title: doc.Title,
		Revision: doc.Revision, ContentHash: digest(doc.Content), ReadAt: time.Now().UTC(),
	}}, nil
}

func (s *Service) checkAgentGrant(ctx context.Context, row connection) error {
	return s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := platform.LockUser(tx, row.UserID); err != nil {
			return err
		}
		local := *s
		local.db = tx
		if err := local.agentAccount(ctx, row.UserID); err != nil {
			return err
		}
		return s.lockGrant(tx, row)
	})
}

func (s *Service) agentAccount(ctx context.Context, user string) error {
	var account auth.User
	err := s.db.WithContext(ctx).Clauses(clause.Locking{Strength: "SHARE"}).
		First(&account, "id = ? AND disabled = false", user).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return auth.ErrUnauthorized
	}
	return err
}
