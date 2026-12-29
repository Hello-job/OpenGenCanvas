package agent

import (
	"encoding/json"
	"opengencanvas.local/server/internal/studio"
	"strings"
	"testing"
)

func TestDirectorGeneralGeometryUsesOwnedReceiptsAndPreservesTransforms(t *testing.T) {
	snap := directorTaskFixture(t)
	snap.OutputProtocol = directorGeometryProtocol
	assetID, projectID := id(), id()
	snap.Models = map[string]studio.DirectorModel{assetID: {Asset: studio.Asset{ID: assetID, ProjectID: projectID, Metadata: json.RawMessage(`{"triangles":8000,"nodes":30,"bounds":[-2,0,-1,2,5,1]}`)}, Source: "immutable-source"}}
	commands := `[{"op":"add_model","ref":"organic","name":"自定义形态","asset":"` + assetID + `","at":[2,0,1],"scale":2},{"op":"add_camera","ref":"geometry-camera","look_at":"organic","shot_size":"wide"}]`
	doc, e := compileDirectorCommands(commandBatch(snap, commands), snap, snap.Document.UpdatedAt)
	if e != nil {
		t.Fatal(e)
	}
	model := directorObject(&doc.Project, "organic")
	if model.Kind != "model" || model.ModelAssetID != assetID || model.ModelProjectID != projectID || model.Color != "#ffffff" {
		t.Fatal("model reference or native materials changed", model)
	}
	camera := directorObject(&doc.Project, "geometry-camera")
	if camera.LookAtPosition[1] != 5 || camera.Position[2] < 14 {
		t.Fatal("model bounds were ignored", camera)
	}
	snap.Document = doc
	next, e := compileDirectorCommands(commandBatch(snap, `[{"op":"update","ref":"organic","asset":"`+assetID+`"}]`), snap, snap.Document.UpdatedAt)
	if e != nil || directorObject(&next.Project, "organic").Position[0] != 2 {
		t.Fatal("replacement lost placement", e)
	}
	snap.OutputProtocol = directorCommandsProtocol
	if _, e = compileDirectorCommands(commandBatch(snap, commands), snap, snap.Document.UpdatedAt); e == nil {
		t.Fatal("legacy protocol can build arbitrary models")
	}
	snap.OutputProtocol = directorGeometryProtocol
	bad := strings.ReplaceAll(commands, assetID, id())
	if _, e = compileDirectorCommands(commandBatch(snap, bad), snap, snap.Document.UpdatedAt); e == nil {
		t.Fatal("unowned model ID accepted")
	}
	instructions := directorExecutionSystem(snap)
	if !strings.Contains(instructions, "director_build_model") || strings.Contains(instructions, "arbitrary meshes are not supported") {
		t.Fatal("geometry prompt still limited to presets")
	}
}

func TestDirectorGeometryBudgetCountsRenderedCopiesAndRollsBack(t *testing.T) {
	snap := directorTaskFixture(t)
	snap.OutputProtocol = directorGeometryProtocol
	assetID := id()
	snap.Models = map[string]studio.DirectorModel{assetID: {Asset: studio.Asset{ID: assetID, ProjectID: id(), Metadata: json.RawMessage(`{"triangles":300000,"nodes":20}`)}}}
	before := string(raw(snap))
	command := func(ref string) string {
		return `{"op":"add_model","ref":"` + ref + `","asset":"` + assetID + `","at":[0,0,0]}`
	}
	if _, e := compileDirectorCommands(commandBatch(snap, "["+command("a")+","+command("b")+"]"), snap, snap.Document.UpdatedAt); e != nil {
		t.Fatal("valid scene budget rejected", e)
	}
	if _, e := compileDirectorCommands(commandBatch(snap, "["+command("a")+","+command("b")+","+command("c")+"]"), snap, snap.Document.UpdatedAt); e == nil {
		t.Fatal("rendered instance budget ignored")
	}
	if string(raw(snap)) != before {
		t.Fatal("rejected geometry mutated the accepted scene")
	}
	model := snap.Models[assetID]
	model.Asset.Metadata = json.RawMessage(`{"triangles":1000,"nodes":4000}`)
	snap.Models[assetID] = model
	if _, e := compileDirectorCommands(commandBatch(snap, "["+command("a")+","+command("b")+","+command("c")+"]"), snap, snap.Document.UpdatedAt); e == nil {
		t.Fatal("scene hierarchy budget ignored")
	}
}
