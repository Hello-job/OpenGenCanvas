package models

// Only retail amounts may cross this boundary. In particular never serialize a
// tariff rule, channel binding, pricing model ID, procurement or markup here.
type PublicPriceItem struct {
	Meter            string `json:"meter"`
	Amount           string `json:"amount"`
	Included         int64  `json:"included,omitempty"`
	MinOutputSeconds int64  `json:"minOutputSeconds,omitempty"`
}

type PublicPrice struct {
	Items   []PublicPriceItem `json:"items,omitempty"`
	Action  string            `json:"action,omitempty"`
	When    map[string]any    `json:"when,omitempty"`
	Unit    string            `json:"unit"`
	Amount  string            `json:"amount,omitempty"`
	Reserve string            `json:"reserve,omitempty"`
	Input   string            `json:"input,omitempty"`
	Output  string            `json:"output,omitempty"`
	Cached  string            `json:"cached,omitempty"`
	Extras  bool              `json:"extras,omitempty"`
	Shadow  bool              `json:"shadow,omitempty"`
}
