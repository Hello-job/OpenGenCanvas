package models

import (
	"strconv"
	"time"
)

// RouteAttempt is internal dispatch history. Only administrative billing views expose it.
type RouteAttempt struct {
	QueuedAt              *time.Time `json:"-"`
	BusinessID            string     `json:"businessId" gorm:"primaryKey"`
	Attempt               int        `json:"attempt" gorm:"primaryKey;autoIncrement:false"`
	ChannelModelID        string     `json:"channelModelId"`
	ChannelRevision       string     `json:"channelRevision"`
	ConnectionID          string     `json:"connectionId"`
	Status                string     `json:"status"`
	Reason                string     `json:"reason"`
	EncryptedReceiptRoute []byte     `json:"-"`
	UpstreamRequestID     string     `json:"upstreamRequestId"`
	CreatedAt             time.Time  `json:"createdAt"`
	UpdatedAt             time.Time  `json:"updatedAt"`
}

func (a RouteAttempt) ReceiptScope() string {
	return a.BusinessID + ":receipt:" + strconv.Itoa(a.Attempt)
}

func (RouteAttempt) TableName() string { return "model_route_attempts" }

// Credentials are encoded only inside the attempt-scoped AEAD envelope.
type receiptRouteSnapshot struct {
	Provider      string
	BaseURL       string
	APIKey        string
	Headers       map[string]string
	NewAPI        bool
	UpstreamModel string
}

func (s *Directory) SealReceiptRoute(a RouteAttempt, c RuntimeConnection, model string) ([]byte, error) {
	return s.SealExecution(a.ReceiptScope(), receiptRouteSnapshot{
		Provider: c.Provider, BaseURL: c.BaseURL, APIKey: c.APIKey, Headers: c.Headers,
		NewAPI: c.NewAPIReceipts, UpstreamModel: model,
	})
}

func (s *Directory) OpenReceiptRoute(a RouteAttempt) (RuntimeConnection, string, error) {
	var snap receiptRouteSnapshot
	if err := s.OpenExecution(a.ReceiptScope(), a.EncryptedReceiptRoute, &snap); err != nil {
		return RuntimeConnection{}, "", err
	}
	return RuntimeConnection{Provider: snap.Provider, BaseURL: snap.BaseURL,
		APIKey: snap.APIKey, Headers: snap.Headers, NewAPIReceipts: snap.NewAPI}, snap.UpstreamModel, nil
}
