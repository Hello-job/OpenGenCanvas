package models

import (
	"context"
	"errors"

	"opengencanvas.local/server/internal/platform"
)

var ErrDocumentLimit = errors.New("agent_document_limit")

// WithChatResources pins the accepting transaction's policy across routing,
// the chosen channel and its fallback snapshots. Never cache across requests.
func (s *Directory) WithChatResources(r platform.ResourcePolicy) *Directory {
	cloned := *s
	cloned.chatResources = &r
	return &cloned
}

func (s *Directory) ForChatRequest(ctx context.Context) (*Directory, error) {
	if s.chatResources != nil {
		return s, nil
	}
	setting, err := platform.Read(s.DB.WithContext(ctx))
	if err != nil {
		return nil, err
	}
	return s.WithChatResources(setting.Policy.Resource), nil
}

// Document limits apply to distinct original files in one message, before
// extracted text enters the model's separate context budget.
type DocumentLimits struct {
	Count    int `json:"count"`
	SingleMB int `json:"singleMB"`
	TotalMB  int `json:"totalMB"`
}

func (c ChatConfig) validDocumentOverrides() bool {
	return (c.MaxDocuments == nil || *c.MaxDocuments >= 0 && *c.MaxDocuments <= 32) &&
		(c.MaxDocumentMB == nil || *c.MaxDocumentMB >= 1 && *c.MaxDocumentMB <= 20) &&
		(c.MaxDocumentsMB == nil || *c.MaxDocumentsMB >= 1 && *c.MaxDocumentsMB <= 640) &&
		(c.MaxDocumentMB == nil || c.MaxDocumentsMB == nil || *c.MaxDocumentMB <= *c.MaxDocumentsMB)
}

// Resolve only on decoded catalog and execution copies. Admin reads and
// writes must retain omitted overrides so the next policy change takes effect.
func (c *ChatConfig) resolveAttachments(r platform.ResourcePolicy) {
	if c.SupportsImages && c.MaxImages == nil {
		c.MaxImages = &r.AgentImages
	}
	if c.MaxDocuments == nil {
		c.MaxDocuments = &r.AgentDocuments
	}
	if c.MaxDocumentsMB == nil {
		c.MaxDocumentsMB = &r.AgentDocumentsMB
	}
	// Uploads happen before model selection, so the shared upload ceiling applies everywhere.
	if c.MaxDocumentMB != nil {
		r.AgentDocumentMB = min(r.AgentDocumentMB, *c.MaxDocumentMB)
	}
	r.AgentDocumentMB = min(r.AgentDocumentMB, *c.MaxDocumentsMB)
	c.MaxDocumentMB = &r.AgentDocumentMB
}

func (c ChatConfig) documentLimits() DocumentLimits {
	return DocumentLimits{Count: *c.MaxDocuments, SingleMB: *c.MaxDocumentMB, TotalMB: *c.MaxDocumentsMB}
}

// AddDocument accounts for one distinct file after ownership verification.
func (in *RouteIntent) AddDocument(size int64) {
	in.DocumentCount++
	in.DocumentBytes += size
	in.LargestDocumentBytes = max(in.LargestDocumentBytes, size)
}

func (l DocumentLimits) Accepts(in RouteIntent) bool {
	return in.DocumentCount <= l.Count && in.LargestDocumentBytes <= int64(l.SingleMB)<<20 &&
		in.DocumentBytes <= int64(l.TotalMB)<<20
}
