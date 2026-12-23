// Package metering defines evidence returned by upstream adapters. It has no
// dependencies on wallet, model catalog, HTTP or task state.
package metering

const QuotaSource = "new_api_quota"

// Receipt reports supplier spend in the original denomination. Credits here
// are supplier units. Neither value is a debit to a customer's wallet.
type Receipt struct {
	RequestID       string `json:"requestId,omitempty"`
	DurationSeconds int    `json:"durationSeconds,omitempty"`
	Source          string `json:"source"`
	Currency        string `json:"currency"`
	Amount          string `json:"amount"`
	Credits         string `json:"credits,omitempty"`
}
