package httpapitest

import (
	"net/http/httptest"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"strconv"
	"testing"
)

func testWeightedBatch(t *testing.T, db *database.DB,
	request func(string, string, string, any, int) *httptest.ResponseRecorder,
	uid func() string, wait func(string, string) generation.Task, wallet func() credits.Overview,
	in generation.ImageToolInput) {
	t.Helper()
	const path = "/api/v1/tools/image-generator/tasks"
	refs := 0
	var prices [4]string
	var total int64
	// Choose a real mixed draw. Stable retries must keep exactly this 2+2 split.
	for draw := 0; draw < 40 && total != 16000; draw++ {
		in.RequestID = uid()
		total = 0
		for i := range prices {
			var q credits.Estimate
			input := credits.EstimateInput{MediaRequestID: in.RequestID, BatchIndex: i, ReferenceCount: &refs,
				Input: credits.QuoteInput{
					ScopeID: in.ScopeID, ModelID: in.ModelID, TemplateRevision: in.TemplateRevision,
					Prompt: in.Prompt, Parameters: in.Parameters,
				}}
			decodeBillingResponse(t, request("POST", "/api/v1/credit-estimates", "owner", input, 200), &q)
			prices[i] = q.Amount
			n, e := strconv.ParseInt(q.Amount, 10, 64)
			if e != nil || n != 3000 && n != 5000 {
				t.Fatalf("slot %d: %+v", i, q)
			}
			total += n
		}
	}
	if total != 16000 {
		t.Fatal("no mixed draw")
	}
	before := wallet().Accounts[0]
	var approval struct{ Confirmation credits.ConfirmationRequired }
	decodeBillingResponse(t, request("POST", path, "owner", in, 409), &approval)
	if approval.Confirmation.Amount != total || approval.Confirmation.Count != 4 {
		t.Fatal("inconsistent approval", approval)
	}
	var batch, replay generation.ImageToolBatch
	decodeBillingResponse(t, request("POST", path, "owner",
		approvedSubmission{in, approval.Confirmation.ID}, 201), &batch)
	if len(batch.Tasks) != 4 {
		t.Fatal("wrong batch size")
	}
	for i, item := range batch.Tasks {
		task := wait(item.ID, "succeeded")
		assertCreditReceipt(t, task.Billing, "enforced", "settled", "3000")
		var original credits.Quote
		err := db.ORM.First(&original, "id=?", *task.Billing.QuoteID).Error
		if err != nil || strconv.FormatInt(original.Amount, 10) != prices[i] {
			t.Fatal("changed authorization", i, err)
		}
		if original.Amount == 5000 {
			var count int64
			err := db.ORM.Table("credit_channel_reprices").
				Where("charge_id=? AND amount=5000 AND next_amount=3000", task.Billing.ID).Count(&count).Error
			if err != nil || count != 1 {
				t.Fatal("missing immutable repricing history", i, err)
			}
		}
	}
	decodeBillingResponse(t, request("POST", path, "owner", in, 201), &replay)
	after := wallet().Accounts[0]
	if len(replay.Tasks) != 4 || replay.Tasks[0].ID != batch.Tasks[0].ID ||
		before.Available-after.Available != 12000 || before.Reserved != after.Reserved {
		t.Fatal("batch replay or wallet drift", before, after)
	}
}
