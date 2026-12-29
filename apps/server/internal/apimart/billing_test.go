package apimart

import (
	"net/http"
	"testing"

	"opengencanvas.local/server/internal/models"
)

func TestReceiptRequiresUniqueConsumption(t *testing.T) {
	const zero = `{"task_id":"job","type":"consume","cost_usd":0,"cost_credits":0}`
	for _, tc := range []struct {
		data  string
		valid bool
	}{{zero, true}, {zero + "," + zero, false},
		{zero + `,{"task_id":"job","type":"consume","cost_usd":"bad"}`, false}} {
		c := Client{HTTP: &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
			if r.Method != "GET" || r.URL.Path != "/v1/logs/requests/job" {
				t.Fatal(r.Method, r.URL.Path)
			}
			return response(200, `{"request_id":"job","data":[`+tc.data+`]}`), nil
		})}}
		conn := models.RuntimeConnection{Provider: "apimart", BaseURL: "https://api.apimart.ai/v1"}
		b, _ := c.ReadBill(t.Context(), conn, "job")
		if (b != nil) != tc.valid || b != nil && b.RequestID != "job" {
			t.Fatal(tc, b)
		}
	}
}
