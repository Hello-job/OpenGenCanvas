package assets

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/platform"
	"time"
)

// AgentFileSource records an immutable, user-owned external document snapshot.
type AgentFileSource struct {
	Provider    string    `json:"provider"`
	URL         string    `json:"url"`
	DocumentID  string    `json:"documentId"`
	Title       string    `json:"title"`
	Revision    string    `json:"revision"`
	ContentHash string    `json:"contentHash"`
	ReadAt      time.Time `json:"readAt"`
}

type AgentFile struct {
	Source           *AgentFileSource `json:"source,omitempty" gorm:"serializer:json;type:jsonb"`
	ID               string           `json:"id" gorm:"primaryKey"`
	UserID           string           `json:"-"`
	Name             string           `json:"name"`
	ContentType      string           `json:"contentType"`
	ByteSize         int64            `json:"byteSize"`
	TextContent      string           `json:"-"`
	ParserRevision   string           `json:"-"`
	StorageProfileID *string          `json:"-"`
	StorageBackend   string           `json:"-"`
	StorageKey       string           `json:"-"`
	CreatedAt        time.Time        `json:"createdAt"`
	URL              string           `json:"url" gorm:"-"`
}

func (AgentFile) TableName() string { return "agent_files" }

type agentFileReceipt struct {
	UserID      string `gorm:"primaryKey"`
	RequestID   string `gorm:"primaryKey"`
	RequestHash string
	FileID      string
	CreatedAt   time.Time
}

func (agentFileReceipt) TableName() string { return "agent_file_upload_requests" }

func (s *Service) UploadAgentFile(ctx context.Context, user, requestID, filename string, data []byte) (AgentFile, error) {
	return s.ImportAgentFile(ctx, user, requestID, filename, data, nil)
}

// ImportAgentFile is a server-only entry point; clients cannot supply source metadata.
func (s *Service) ImportAgentFile(ctx context.Context, user, requestID, filename string,
	data []byte, source *AgentFileSource) (AgentFile, error) {
	var result AgentFile
	name, err := documentName(filename)
	if err != nil || !validID(requestID) {
		return result, ErrFileInvalid
	}
	sum := sha256.New()
	sum.Write([]byte(name + "\x00"))
	sum.Write(data)
	if source != nil {
		metadata, e := json.Marshal(source)
		if e != nil {
			return result, e
		}
		sum.Write([]byte("\x00external-snapshot\x00"))
		sum.Write(metadata)
	}
	digest := hex.EncodeToString(sum.Sum(nil))
	err = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := platform.LockUser(tx, user); e != nil {
			return e
		}
		if e := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?, 73))", user).Error; e != nil {
			return e
		}
		var receipt agentFileReceipt
		e := tx.First(&receipt, "user_id = ? AND request_id = ?", user, requestID).Error
		if e == nil {
			if receipt.RequestHash != digest {
				return ErrConflict
			}
			return tx.First(&result, "id = ? AND user_id = ?", receipt.FileID, user).Error
		}
		if !errors.Is(e, gorm.ErrRecordNotFound) {
			return e
		}
		return s.createAgentFile(ctx, tx, user, requestID, name, digest, data, source, &result)
	})
	if err != nil {
		return AgentFile{}, err
	}
	result.URL = "/api/v1/agent/files/" + result.ID
	return result, nil
}

func (s *Service) AgentFile(ctx context.Context, user, id string) (AgentFile, error) {
	var file AgentFile
	if !validID(id) {
		return file, gorm.ErrRecordNotFound
	}
	if err := s.DB.WithContext(ctx).First(&file, "id = ? AND user_id = ?", id, user).Error; err != nil {
		return file, err
	}
	file.URL = "/api/v1/agent/files/" + file.ID
	return file, nil
}

func (s *Service) createAgentFile(ctx context.Context, tx *gorm.DB, user, requestID, name, digest string,
	data []byte, source *AgentFileSource, result *AgentFile) error {
	setting, err := platform.Read(tx)
	if err != nil {
		return err
	}
	if len(data) > setting.Policy.Resource.AgentDocumentMB*1024*1024 {
		return ErrFileTooLarge
	}
	if err := platform.UploadMedia(tx, user, setting.Policy, int64(len(data))); err != nil {
		return err
	}
	parseCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	text, mime, err := ExtractDocument(parseCtx, name, data)
	if err != nil {
		return err
	}
	profile, err := s.Storage.ActiveProfile(tx)
	if err != nil {
		return err
	}
	id := newID()
	object, err := s.Storage.PutDocumentObject(ctx, profile, id, data, mime)
	if err != nil {
		return err
	}
	*result = AgentFile{Source: source, ID: id, UserID: user, Name: name, ContentType: mime, ByteSize: int64(len(data)),
		TextContent: text, ParserRevision: "agent-documents-v1", StorageProfileID: object.ProfileID,
		StorageBackend: object.Backend, StorageKey: object.Key}
	if err := tx.Create(result).Error; err != nil {
		return err
	}
	return tx.Create(&agentFileReceipt{UserID: user, RequestID: requestID, RequestHash: digest, FileID: id}).Error
}
