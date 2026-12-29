package credits

import (
	"encoding/json"

	"opengencanvas.local/server/internal/gateway"
)

type PurchaseCoverage struct {
	Confirmed int `json:"confirmed"`
	Missing   int `json:"missing"`
	Disputed  int `json:"disputed"`
	Rejected  int `json:"rejected"`
}

type attemptCostCoverage struct {
	Attempt   int    `json:"attempt"`
	ChannelID string `json:"channelId"`
	Status    string `json:"status"`
	Disputed  bool   `json:"disputed"`
}

func coverageAttempts(r reportCharge) ([]attemptCostCoverage, error) {
	var attempts []attemptCostCoverage
	if r.AttemptCostsJSON == "" {
		return attempts, nil
	}
	err := json.Unmarshal([]byte(r.AttemptCostsJSON), &attempts)
	return attempts, err
}

func coverageByAttempt(evidence []CostEvidence) map[int]bool {
	known := map[int]bool{}
	for _, e := range evidence {
		known[e.Attempt] = gateway.CostValue(e.Amount) != nil
	}
	return known
}

func (c *PurchaseCoverage) add(r reportCharge, v ExecutionView, channel string) error {
	attempts, err := coverageAttempts(r)
	if err != nil {
		return err
	}
	var evidence []CostEvidence
	if err := json.Unmarshal([]byte(r.EvidenceJSON), &evidence); err != nil {
		return err
	}
	known := coverageByAttempt(evidence)
	if bill := v.SupplierBill; bill != nil {
		value := bill.Amount
		if bill.Currency == "QUOTA" && value == "" {
			value = bill.Credits
		}
		if gateway.CostValue(value) != nil {
			known[r.RouteAttempt+1] = true
		}
	}
	for _, a := range attempts {
		if channel != "" && a.ChannelID != channel {
			continue
		}
		switch {
		case a.Disputed:
			c.Disputed++
		case known[a.Attempt]:
			c.Confirmed++
		case a.Status == "rejected":
			c.Rejected++
		case a.Status == "succeeded", a.Status == "failed", a.Status == "uncertain":
			c.Missing++
		}
	}
	return nil
}

func incompletePriorAttempt(r reportCharge, evidence []CostEvidence) bool {
	attempts, err := coverageAttempts(r)
	if err != nil {
		return true
	}
	known := coverageByAttempt(evidence)
	for _, a := range attempts {
		if a.Disputed || a.Attempt < r.RouteAttempt+1 && !known[a.Attempt] && a.Status != "rejected" {
			return true
		}
	}
	return false
}
