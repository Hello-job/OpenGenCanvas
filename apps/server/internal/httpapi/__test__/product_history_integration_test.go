package httpapitest

import (
	"encoding/json"
	"net/url"
	"testing"
	"time"

	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
)

func testProductHistoryIntegration(t *testing.T, db *database.DB, scopeID string,
	request func(string, string, any, string, bool, int) []byte, id func() string,
) {
	t.Helper()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	const path = "/api/v1/tools/product-set/history"
	query := path + "?scopeId=" + scopeID + "&productTool=product-set"
	var initial generation.ProductHistoryPage
	must(json.Unmarshal(request("GET", query, nil, "viewer", false, 200), &initial))
	if len(initial.Batches) != 1 || len(initial.Batches[0].Tasks) != 7 {
		t.Fatal("legacy suite was split")
	}
	original := initial.Batches[0]
	var detail generation.ProductHistoryBatch
	must(json.Unmarshal(request("GET", path+"/"+original.Tasks[3].ID+"?scopeId="+scopeID,
		nil, "viewer", false, 200), &detail))
	if detail.ID != original.ID || len(detail.Tasks) != 7 {
		t.Fatal("member lookup lost whole suite")
	}
	request("GET", query, nil, "", false, 401)
	request("GET", query, nil, "outside", false, 404)
	request("GET", path+"/"+original.ID+"?scopeId="+scopeID, nil, "outside", false, 404)
	request("GET", path+"/"+original.ID+"?scopeId=personal:image-tool-owner", nil, "owner", false, 404)
	request("GET", query+"&cursor=invalid", nil, "owner", false, 400)
	request("GET", query+"&status=unknown", nil, "owner", false, 400)
	request("GET", path+"?scopeId="+scopeID+"&productTool=unknown", nil, "owner", false, 400)

	// Seed only history rows in the isolated database: these do not dispatch provider requests.
	var template generation.Task
	must(db.ORM.First(&template, "id=?", original.Tasks[0].ID).Error)
	stamp := time.Now().UTC().Add(-time.Hour).Truncate(time.Microsecond)
	batchIDs := []string{}
	for group := 0; group < 25; group++ {
		batchID := id()
		batchIDs = append(batchIDs, batchID)
		for _, index := range []int{3, 1, 2} {
			row := template
			row.ID, row.RequestID, row.BillingProtocol = id(), id(), 0
			row.CreatedAt, row.UpdatedAt, row.UserPrompt = stamp, stamp, "历史分组夹具"
			row.Status, row.ErrorCode = "succeeded", ""
			if index == 3 {
				switch group {
				case 0:
					row.Status, row.ErrorCode = "failed", "generation_failed"
				case 1:
					row.Status = "uncertain"
				case 2:
					row.Status = "queued"
				}
			}
			snapshot := generation.ProductSetSnapshot{ProductSetSelection: generation.ProductSetSelection{
				Tool: "product-set", Platform: "amazon", Language: "en", Mode: "custom", White: 1, Scene: 1, Detail: 1},
				BatchID: batchID, Shot: "detail", Index: index, Total: 3, Revision: "product-set-v1"}
			data, err := json.Marshal(snapshot)
			must(err)
			row.ProductSetJSON = string(data)
			must(db.ORM.Create(&row).Error)
		}
	}
	// Request IDs are account scoped: equal batchId in the same team must remain separate.
	other := template
	other.ID, other.RequestID, other.UserID, other.BillingProtocol = id(), id(), "image-tool-viewer", 0
	other.CreatedAt, other.UpdatedAt, other.UserPrompt = stamp, stamp, "历史分组夹具"
	snapshot := *original.Tasks[0].ProductSet
	snapshot.BatchID, snapshot.Index, snapshot.Total = batchIDs[0], 1, 1
	data, err := json.Marshal(snapshot)
	must(err)
	other.ProductSetJSON = string(data)
	must(db.ORM.Create(&other).Error)

	filtered := query + "&search=" + url.QueryEscape("历史分组夹具")
	seen := map[string]bool{}
	cursor := ""
	for pageIndex := 0; pageIndex < 2; pageIndex++ {
		var page generation.ProductHistoryPage
		must(json.Unmarshal(request("GET", filtered+cursor, nil, "viewer", false, 200), &page))
		want := 24
		if pageIndex == 1 {
			want = 2
		}
		if len(page.Batches) != want {
			t.Fatalf("page has %d groups, expected %d", len(page.Batches), want)
		}
		for _, batch := range page.Batches {
			if seen[batch.ID] {
				t.Fatal("cursor repeated batch")
			}
			seen[batch.ID] = true
			count := 3
			if batch.ID == other.ID {
				count = 1
			}
			if len(batch.Tasks) != count {
				t.Fatal("batch split by pagination or merged across accounts")
			}
			for index, task := range batch.Tasks {
				if task.ProductSet.Index != index+1 {
					t.Fatal("shot order changed")
				}
			}
		}
		if pageIndex == 0 {
			if page.NextCursor == nil {
				t.Fatal("missing batch cursor")
			}
			cursor = "&cursor=" + url.QueryEscape(*page.NextCursor)
		} else if page.NextCursor != nil {
			t.Fatal("unexpected extra batch page")
		}
	}
	for _, status := range []string{"failed", "uncertain", "active"} {
		var page generation.ProductHistoryPage
		must(json.Unmarshal(request("GET", filtered+"&status="+status, nil, "viewer", false, 200), &page))
		if len(page.Batches) != 1 || len(page.Batches[0].Tasks) != 3 {
			t.Fatal("filter removed nonmatching siblings")
		}
	}
	var succeeded generation.ProductHistoryPage
	must(json.Unmarshal(request("GET", filtered+"&status=succeeded", nil, "viewer", false, 200), &succeeded))
	if len(succeeded.Batches) != 23 {
		t.Fatal("partial failures appeared as completed suites")
	}
	for _, tool := range []string{"detail-page", "hot-seller-replicate", "product-retouch", "product-recolor"} {
		var page generation.ProductHistoryPage
		must(json.Unmarshal(request("GET", path+"?scopeId="+scopeID+"&productTool="+tool,
			nil, "viewer", false, 200), &page))
		if len(page.Batches) != 1 {
			t.Fatal("tool histories merged")
		}
	}
}
