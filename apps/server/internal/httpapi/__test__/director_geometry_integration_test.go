package httpapitest

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/studio"
)

// A generic procedural source fixture, not a new production subject preset.
const directorGeometryFixture = `const scene=new THREE.Scene();
const wood=new THREE.MeshStandardMaterial({color:'#6e4b30',roughness:.93});
const leafGeometry=new THREE.BufferGeometry();
leafGeometry.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0,-.065,.14,.018,0,.22,.04,.065,.14,.018,0,.42,0],3));
leafGeometry.setIndex([0,1,2,0,2,3,1,4,2,2,4,3]);leafGeometry.computeVertexNormals();
const leafMaterials=['#355e31','#4a7738','#668c3f','#759348'].map(color=>new THREE.MeshStandardMaterial({color,roughness:.85,side:THREE.DoubleSide}));
let seed=8301;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
const branch=(points,radius,name,parent)=>{const curve=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));const mesh=new THREE.Mesh(new THREE.TubeGeometry(curve,14,radius,7,false),wood);mesh.name=name;parent.add(mesh)};
for(let tree=0;tree<3;tree++){const root=new THREE.Group();root.name='树木 '+(tree+1);root.userData.studioId='tree-'+tree;root.position.set((tree-1)*3.7,0,tree===1?-1.5:0);root.rotation.y=tree*.87;scene.add(root);
branch([[0,0,0],[.05,.8,0],[-.08,1.7,.03],[.1,2.6,0],[0,3.4,.03]],.12,'树干',root);
for(let b=0;b<18;b++){const a=b*2.39996,h=1.2+b*.1,len=.9+random()*.8;const end=[Math.cos(a)*len,h+.65+random()*.5,Math.sin(a)*len];branch([[.04,h,0],[end[0]*.48,h+.28,end[2]*.48],end],.018+random()*.022,'分枝 '+b,root);
for(let j=0;j<42;j++){const leaf=new THREE.Mesh(leafGeometry,leafMaterials[Math.floor(random()*4)]);const theta=random()*Math.PI*2,r=Math.sqrt(random())*.72;leaf.position.set(end[0]+Math.cos(theta)*r,end[1]+(random()-.5)*.8,end[2]+Math.sin(theta)*r);leaf.rotation.set(random()*Math.PI,random()*Math.PI*2,random()*Math.PI);leaf.scale.setScalar(.55+random()*.65);root.add(leaf)}}}
return {scene,animations:[]}`
const directorGeometrySecondFixture = `const scene=new THREE.Scene();const group=new THREE.Group();group.name='机械花';group.userData.studioId='mechanism';scene.add(group);for(let i=0;i<12;i++){const mesh=new THREE.Mesh(new THREE.TorusGeometry(.9,.1,12,48,Math.PI*1.3),new THREE.MeshStandardMaterial({color:i%2?'#b89755':'#a6b8c5',metalness:.7,roughness:.28}));mesh.position.set(Math.cos(i/12*Math.PI*2)*.7,1.8,Math.sin(i/12*Math.PI*2)*.7);mesh.rotation.set(i*.2,i/12*Math.PI*2,Math.PI/4);group.add(mesh)}return {scene,animations:[]}`

func testDirectorGeometry(t *testing.T, ctx context.Context, db *database.DB, service *agent.Service, canvases *canvas.Service, model models.Published, template canvas.DirectorDeskNodeDocument, request func(string, string, any, string, int) []byte, token, other string) {
	t.Helper()
	must := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	uid := func(n int) string { return fmt.Sprintf("df000000-0000-4000-8000-%012d", n) }
	cid, nid, page, sid := uid(1), uid(2), uid(3), uid(4)
	base := "/api/v1/canvases/" + cid
	request("PUT", base, map[string]string{"name": "通用几何导演台"}, token, 201)
	var lease canvas.Lease
	must(json.Unmarshal(request("POST", base+"/lease", canvas.LeaseInput{SessionID: page}, token, 200), &lease))
	access := canvas.Access{SessionID: page, Generation: lease.Generation}
	doc := template
	doc.Generation = nil
	doc.Project.CameraShots = nil
	data := canvas.Data{Prompt: "生成有枝叶层次的树木", Director: &doc}
	node := canvas.Node{ID: nid, Type: "director", Name: "3D 导演台", SchemaVersion: 1, Position: canvas.Point{X: 300, Y: 200}, Size: canvas.Size{Width: 420, Height: 236}, Data: data}
	request("POST", base+"/batch", canvas.Batch{Access: access, RequestID: uid(5), Nodes: canvas.NodeBatch{Create: []canvas.Node{node}}}, token, 200)
	revision := int64(1)
	save := func(want int) {
		request("POST", base+"/batch", canvas.Batch{Access: access, RequestID: studio.NewID(), BaseRevision: revision, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: nid, Changes: canvas.NodeChanges{Data: &data}}}}}, token, want)
		if want == 200 {
			revision++
		}
	}
	var posts atomic.Int64
	service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		posts.Add(1)
		encoded, _ := io.ReadAll(req.Body)
		var body struct {
			Tools []struct {
				Function struct {
					Name string `json:"name"`
				} `json:"function"`
			} `json:"tools"`
			Messages []map[string]json.RawMessage `json:"messages"`
		}
		must(json.Unmarshal(encoded, &body))
		if len(body.Tools) != 4 {
			t.Fatal("generic tools not enabled", len(body.Tools))
		}
		lastUser := -1
		user := ""
		for i, m := range body.Messages {
			if string(m["role"]) == `"user"` {
				lastUser = i
				user = string(m["content"])
			}
		}
		count := 0
		revisionKey := ""
		assetID := ""
		existing := false
		for _, m := range body.Messages[lastUser+1:] {
			if string(m["role"]) == `"tool"` {
				count++
				var text string
				_ = json.Unmarshal(m["content"], &text)
				var receipt map[string]json.RawMessage
				_ = json.Unmarshal([]byte(text), &receipt)
				if receipt["details"] != nil {
					_ = json.Unmarshal(receipt["details"], &receipt)
				}
				if receipt["base_revision"] != nil {
					_ = json.Unmarshal(receipt["base_revision"], &revisionKey)
					var p canvas.DirectorDeskProject
					_ = json.Unmarshal(receipt["project"], &p)
					for _, o := range p.Objects {
						if o.ID == "custom-model" {
							existing = true
						}
					}
				}
				if receipt["asset"] != nil {
					_ = json.Unmarshal(receipt["asset"], &assetID)
				}
			}
		}
		delta := map[string]any{}
		finish := "stop"
		call := func(id, name string, args any) any {
			return map[string]any{"index": 0, "id": id, "type": "function", "function": map[string]any{"name": name, "arguments": string(mustJSON(args))}}
		}
		switch count {
		case 0:
			a := call("read", "director_read_scene", map[string]any{})
			b := call("assets", "director_list_assets", map[string]any{}).(map[string]any)
			b["index"] = 1
			delta["content"] = "先核对场景与构建能力。"
			delta["tool_calls"] = []any{a, b}
			finish = "tool_calls"
		case 2:
			source := directorGeometryFixture
			if strings.Contains(user, "机械") {
				source = directorGeometrySecondFixture
			}
			delta["tool_calls"] = []any{call("build", "director_build_model", map[string]any{"base_revision": revisionKey, "source": source})}
			finish = "tool_calls"
		case 3:
			if assetID == "" {
				t.Fatal("model build receipt missing")
			}
			op := "add_model"
			if existing {
				op = "update"
			}
			commands := []any{map[string]any{"op": op, "ref": "custom-model", "name": "自定义形态", "asset": assetID, "at": []int{0, 0, -2}}}
			if !existing {
				commands = append(commands, map[string]any{"op": "add_camera", "ref": "model-camera", "look_at": "custom-model", "shot_size": "wide", "angle": "eye"})
			}
			if strings.Contains(user, "截图") {
				commands = append(commands, map[string]any{"op": "capture"})
			}
			delta["tool_calls"] = []any{call("apply", "director_apply", map[string]any{"base_revision": revisionKey, "commands": commands})}
			finish = "tool_calls"
		default:
			delta["content"] = "模型与场景结果已就绪。"
		}
		stream := fmt.Sprintf("data: %s\n\ndata: %s\n\ndata: [DONE]\n\n", mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": delta, "finish_reason": nil}}}), mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{}, "finish_reason": finish}}, "usage": map[string]int{"prompt_tokens": 100, "completion_tokens": 200, "total_tokens": 300}}))
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(stream)), Header: http.Header{"Content-Type": []string{"text/event-stream"}}}, nil
	})}
	admit := func(prompt string, n int) agent.Run {
		doc.UpdatedAt = time.Now().UTC().Format(time.RFC3339Nano)
		doc.Generation = &canvas.DirectorGeneration{ConversationID: sid, RequestID: uid(n), ModelID: model.ID, ModelRevision: "chat-v1:1", DocumentUpdatedAt: doc.UpdatedAt, Prompt: prompt, Status: "pending"}
		data.Director = &doc
		save(200)
		input := agent.Input{RequestID: uid(n), ModelID: model.ID, ModelRevision: "chat-v1:1", Director: &agent.DirectorInput{CanvasID: cid, NodeID: nid, CanvasRevision: revision, SessionID: page, LeaseGeneration: lease.Generation, DocumentUpdatedAt: doc.UpdatedAt}}
		var run agent.Run
		must(json.Unmarshal(request("POST", "/api/v1/agent/runs", input, token, 202), &run))
		return run
	}

	// No unavailable builder may create a billable model run or a River job.
	doc.Generation = &canvas.DirectorGeneration{ConversationID: sid, RequestID: uid(99), ModelID: model.ID, ModelRevision: "chat-v1:1", DocumentUpdatedAt: doc.UpdatedAt, Prompt: "检查构建器", Status: "pending"}
	data.Director = &doc
	save(200)
	unavailable := agent.Input{RequestID: uid(99), ModelID: model.ID, ModelRevision: "chat-v1:1", Director: &agent.DirectorInput{CanvasID: cid, NodeID: nid, CanvasRevision: revision, SessionID: page, LeaseGeneration: lease.Generation, DocumentUpdatedAt: doc.UpdatedAt}}
	oldImage := service.Studios.Sandbox.Image
	service.Studios.Sandbox.Image = ""
	request("POST", "/api/v1/agent/runs", unavailable, token, 503)
	service.Studios.Sandbox.Image = oldImage
	var unavailableRuns int64
	must(db.ORM.Table("agent_runs").Where("request_id=?", uid(99)).Count(&unavailableRuns).Error)
	if unavailableRuns != 0 || posts.Load() != 0 {
		t.Fatal("unavailable builder accepted a model request")
	}
	run := admit("生成有枝叶层次的树木", 10)
	must(service.Execute(ctx, run.ID))
	detail, e := service.Run(ctx, "director-task-user", run.ID, false)
	must(e)
	if detail.Run.Status != "succeeded" {
		t.Fatal("generic geometry runtime", detail.Run.Status, detail.Run.ErrorCode)
	}
	if posts.Load() != 4 {
		t.Fatal("incorrect generic model loop", posts.Load())
	}
	var preview agent.DirectorPreview
	must(json.Unmarshal(request("GET", "/api/v1/agent/requests/"+run.RequestID+"/director-preview", nil, token, 200), &preview))
	object := preview.Director.Project.Objects[len(preview.Director.Project.Objects)-2]
	if object.Kind != "model" || !studio.ValidID(object.ModelAssetID) || !studio.ValidID(object.ModelProjectID) {
		t.Fatal("model is still a preset", object)
	}
	assetPath := "/api/v1/studios/" + object.ModelProjectID + "/assets/" + object.ModelAssetID
	request("GET", assetPath, nil, "", 401)
	request("GET", assetPath, nil, other, 404)
	bytes := request("GET", assetPath, nil, token, 200)
	info, e := studio.InspectGLB(bytes)
	must(e)
	if info.Meshes < 10 || info.Triangles < 1000 {
		t.Fatal("fixture geometry missing", info)
	}
	request("GET", "/api/v1/studios/"+object.ModelProjectID, nil, token, 404)
	data.Director = preview.Director
	must(db.ORM.Exec(`CREATE FUNCTION director_model_ref_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'director model index failure'; END $$`).Error)
	must(db.ORM.Exec(`CREATE TRIGGER director_model_ref_failure BEFORE INSERT ON canvas_node_model_assets FOR EACH ROW EXECUTE FUNCTION director_model_ref_failure()`).Error)
	save(500)
	var persisted canvas.Document
	persisted, e = canvases.Get(ctx, "director-task-user", cid)
	must(e)
	if persisted.Canvas.Revision != revision || len(persisted.Nodes[0].Data.Director.Project.Objects) != len(doc.Project.Objects) {
		t.Fatal("model save partially committed")
	}
	must(db.ORM.Exec(`DROP TRIGGER director_model_ref_failure ON canvas_node_model_assets`).Error)
	save(200)
	doc = *preview.Director
	persisted, e = canvases.Get(ctx, "director-task-user", cid)
	must(e)
	if len(persisted.Nodes[0].DirectorModels) != 1 {
		t.Fatal("model metadata not restored")
	}
	oldProject := data.Director.Project.Objects[len(data.Director.Project.Objects)-2].ModelProjectID
	data.Director.Project.Objects[len(data.Director.Project.Objects)-2].ModelProjectID = uid(999)
	save(400)
	data.Director.Project.Objects[len(data.Director.Project.Objects)-2].ModelProjectID = oldProject
	history := string(request("GET", "/api/v1/agent/canvases/"+cid+"/directors/"+nid+"/conversation", nil, token, 200))
	if strings.Contains(history, "new THREE") || strings.Contains(history, "source_hash") || !strings.Contains(history, "triangleCount") {
		t.Fatal("geometry history leaked source or omitted progress")
	}
	var sources int64
	must(db.ORM.Table("director_model_sources").Where("run_id=?", run.ID).Count(&sources).Error)
	if sources != 1 {
		t.Fatal("duplicate geometry archive")
	}
	// A second, unrelated shape follows the same tools; no new subject enum.
	run2 := admit("换成机械花", 11)
	must(service.Execute(ctx, run2.ID))
	must(json.Unmarshal(request("GET", "/api/v1/agent/requests/"+run2.RequestID+"/director-preview", nil, token, 200), &preview))
	replacement := preview.Director.Project.Objects[len(preview.Director.Project.Objects)-2]
	if replacement.ModelAssetID == object.ModelAssetID || replacement.ID != object.ID {
		t.Fatal("generic replacement lost identity")
	}
	// Keep the first saved scene for visual browser inspection; the late result
	// must not overwrite a manual document edit.
	doc.UpdatedAt = time.Now().UTC().Format(time.RFC3339Nano)
	data.Director = &doc
	save(200)
	request("GET", "/api/v1/agent/requests/"+run2.RequestID+"/director-preview", nil, token, 409)
	must(canvases.Release(ctx, "director-task-user", cid, access))
	if path := os.Getenv("DIRECTOR_PROMPT_UI_INFO"); path != "" {
		must(os.WriteFile(path, []byte(mustJSON(map[string]string{"email": "director-task-user@example.test", "password": "Director task fixture 123!", "canvasId": cid, "nodeId": nid, "modelId": model.ID})), 0600))
	}
}
