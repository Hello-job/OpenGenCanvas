package studio_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/studio"
)

func TestCameraSubjectsBuildAndPersistence(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Skip("isolated PostgreSQL required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	db, err := database.Open(ctx, dsn)
	must(err)
	defer db.Close()
	must(database.Migrate(ctx, db))
	cipher, err := models.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{9}, 32)))
	must(err)
	store, err := storage.New(db.ORM, cipher, t.TempDir(), "")
	must(err)
	service := &studio.Service{DB: db.ORM, Storage: store,
		Sandbox: studio.Sandbox{Docker: "docker", Image: "opengencanvas-scene-runtime:local"}}
	owner := studio.NewID()
	must(db.ORM.Create(&auth.User{ID: owner, Email: owner + "@example.test", PasswordHash: "fixture", Role: "user"}).Error)
	project, err := service.Create(ctx, owner, studio.NewID(), "Camera conditions fixture")
	must(err)
	source := `const scene=new THREE.Scene();const wrapper=new THREE.Group();wrapper.userData.studioId='wrapper';scene.add(wrapper);const actor=new THREE.Group();actor.name='Actor';actor.userData.studioId='actor';wrapper.add(actor);const body=new THREE.Mesh(new THREE.BoxGeometry(1,2,1),new THREE.MeshStandardMaterial());body.userData.studioId='body';actor.add(body);const camera=new THREE.PerspectiveCamera();camera.userData.studioId='camera';scene.add(camera);return {scene,animations:[new THREE.AnimationClip('Move',8,[new THREE.VectorKeyframeTrack('Actor.position',[0,8],[0,0,0,0,0,12])])]}`
	plan := studio.CameraPlan{SubjectID: "base/actor", SubjectMotion: "animated", Framing: "follow", Shots: []studio.PrevisShot{{ID: "chase", CameraID: "chase", Name: "Chase", Motion: "follow", Position: studio.Vec3{0, 2, -5}, LookAt: studio.Vec3{0, 1, 0}, Duration: 8}}}
	plan, err = studio.ResolveCameraPlan(plan)
	must(err)
	doc, err := studio.PrepareCameraPlan(studio.EmptyDocument(), plan)
	must(err)
	// A failed target check happens before asset, quota and receipt writes.
	bad := plan
	bad.SubjectID = "base/missing"
	bad.Shots = append([]studio.PrevisShot(nil), plan.Shots...)
	bad.Shots[0].TargetID = "base/missing"
	var failure error
	must(db.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		_, failure = service.BuildWithCameraPlan(tx, owner, project.ID, studio.NewID(), source, "", 0, &doc, &bad)
		return nil
	}))
	var buildError *studio.BuildError
	if !errors.As(failure, &buildError) || !strings.Contains(buildError.Diagnostic, "unique exported") {
		t.Fatalf("missing target was not rejected: %v", failure)
	}
	var assetCount int64
	must(db.ORM.Model(&studio.Asset{}).Where("project_id=?", project.ID).Count(&assetCount).Error)
	if assetCount != 0 {
		t.Fatal("invalid scene was archived")
	}
	var receiptCount int64
	must(db.ORM.Model(&studio.Receipt{}).Where("project_id=?", project.ID).Count(&receiptCount).Error)
	if receiptCount != 0 {
		t.Fatal("invalid build got a successful receipt")
	}
	var result studio.BuildResult
	must(db.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var e error
		result, e = service.BuildWithCameraPlan(tx, owner, project.ID, studio.NewID(), source, "", 0, &doc, &plan)
		return e
	}))
	data, err := store.ReadObject(ctx, result.Asset.StorageProfileID, result.Asset.StorageKey)
	must(err)
	for _, target := range []string{"base/wrapper", "base/camera", "base/missing"} {
		check := plan
		check.SubjectID = target
		check.Shots = append([]studio.PrevisShot(nil), plan.Shots...)
		check.Shots[0].TargetID = target
		if studio.ValidateCameraSubjects(doc, check, data) == nil {
			t.Fatalf("invalid root accepted: %s", target)
		}
	}
	doc.BaseAssetID = result.Asset.ID
	doc.Source = result.Source
	saved, err := service.Save(ctx, owner, project.ID, studio.SaveInput{RequestID: studio.NewID(), Name: project.Name, Document: doc})
	must(err)
	restored, err := service.Get(ctx, owner, project.ID)
	must(err)
	var actual studio.Document
	must(json.Unmarshal(restored.Project.Document, &actual))
	if saved.Revision != 1 || actual.Paths[0].TargetID != "base/actor" || actual.Paths[0].Tracking != "follow" {
		t.Fatal("validated binding lost during save")
	}
	must(db.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error { return service.ValidateCameraPlanTargets(tx, owner, project.ID, actual, plan) }))
	if err := service.ValidateCameraPlanTargets(db.ORM.WithContext(ctx), studio.NewID(), project.ID, actual, plan); !errors.Is(err, studio.ErrNotFound) {
		t.Fatalf("foreign asset was accepted: %v", err)
	}
}
