package canvas

import (
	"context"
	"errors"
	"strings"
	"testing"
)

const (
	probeID      = "12345678-abcd-1234-abcd-1234567890ef"
	probeExtra   = "12345678-abcd-1234-abcd-1234-678-0ef"
	probeOtherID = "ffffffff-ffff-ffff-ffff-ffffffffffff"
)

func TestAblationCanonical(t *testing.T) {
	for _, id := range []string{probeID, strings.ToUpper(probeID), probeOtherID, "00000000-0000-0000-0000-000000000000"} {
		if !validID(id) {
			t.Errorf("rejected existing valid ID %q", id)
		}
	}
}

func TestAblationMalformed(t *testing.T) {
	for _, id := range []string{
		"", probeID[:35], probeID + "0", probeExtra, strings.ReplaceAll(probeID, "-", ""),
		"12345678/abcd-1234-abcd-1234567890ef", "12345678-abcd-1234-abcd-1234567890eg",
		"12345678-abcd-1234-abcd-1234567890é", " 2345678-abcd-1234-abcd-1234567890ef",
	} {
		if validID(id) {
			t.Errorf("accepted malformed ID %q", id)
		}
	}
}

func TestAblationStress(t *testing.T) {
	for first := range len(probeID) {
		if probeID[first] == '-' {
			continue
		}
		for second := first + 1; second < len(probeID); second++ {
			if probeID[second] == '-' {
				continue
			}
			candidate := []byte(probeID)
			candidate[first], candidate[second] = '-', '-'
			if validID(string(candidate)) {
				t.Errorf("accepted extra separators at offsets %d and %d", first, second)
			}
		}
	}
}

func TestAblationGraphAndBatch(t *testing.T) {
	node := Node{ID: probeID, Type: "text", Name: "Text", SchemaVersion: 1, Size: Size{Width: 64, Height: 64}}
	if !validateGraph(map[string]Node{node.ID: node}, nil) {
		t.Fatal("baseline valid graph rejected")
	}
	node.ID = probeExtra
	if validateGraph(map[string]Node{node.ID: node}, nil) {
		t.Error("accepted a malformed node ID in the graph")
	}
	if !batchOK(Batch{RequestID: probeID, Edges: EdgeBatch{Delete: []string{probeOtherID}}}) {
		t.Fatal("baseline valid batch rejected")
	}
	for _, batch := range []Batch{
		{RequestID: probeExtra},
		{RequestID: probeID, Nodes: NodeBatch{Create: []Node{node}}},
		{RequestID: probeID, Nodes: NodeBatch{Update: []NodeUpdate{{ID: probeExtra}}}},
		{RequestID: probeID, Nodes: NodeBatch{Delete: []string{probeExtra}}},
		{RequestID: probeID, Edges: EdgeBatch{Create: []Edge{{ID: probeExtra}}}},
		{RequestID: probeID, Edges: EdgeBatch{Update: []EdgeUpdate{{ID: probeExtra}}}},
		{RequestID: probeID, Edges: EdgeBatch{Delete: []string{probeExtra}}},
	} {
		if batchOK(batch) {
			t.Errorf("accepted a malformed batch: %+v", batch)
		}
	}
}

func TestAblationService(t *testing.T) {
	// A nil database catches any attempt to query or write before rejecting the request.
	service := New(nil)
	ctx := context.Background()
	if _, err := service.Create(ctx, probeOtherID, probeExtra, "Canvas"); !errors.Is(err, ErrInvalid) {
		t.Errorf("malformed canvas ID: %v", err)
	}
	if _, err := service.Save(ctx, probeOtherID, probeID, Batch{RequestID: probeExtra}); !errors.Is(err, ErrInvalid) {
		t.Errorf("malformed save request ID: %v", err)
	}
	if _, err := service.SaveResult(ctx, probeOtherID, probeID, probeExtra); !errors.Is(err, ErrNotFound) {
		t.Errorf("malformed receipt request ID: %v", err)
	}
}
