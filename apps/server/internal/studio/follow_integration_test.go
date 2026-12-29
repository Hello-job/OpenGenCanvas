package studio_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/studio"
)

func TestFollowPersistence(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Skip("isolated PostgreSQL required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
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
	owner := studio.NewID()
	must(db.ORM.Create(&auth.User{ID: owner, Email: owner + "@example.test", PasswordHash: "fixture", Role: "user"}).Error)
	service := &studio.Service{DB: db.ORM}
	project, err := service.Create(ctx, owner, studio.NewID(), "Follow fixture")
	must(err)
	doc, err := studio.PrepareCameraPlan(studio.EmptyDocument(), studio.CameraPlan{Shots: []studio.PrevisShot{{ID: "follow", CameraID: "camera", Name: "Follow", Motion: "follow", Tracking: "follow", TargetID: "base/actor", Position: studio.Vec3{0, 2, -5}, LookAt: studio.Vec3{0, 1, 0}, Duration: 8}}})
	must(err)
	input := studio.SaveInput{RequestID: studio.NewID(), BaseRevision: project.Revision, Name: project.Name, Document: doc}
	saved, err := service.Save(ctx, owner, project.ID, input)
	must(err)
	replay, err := service.Save(ctx, owner, project.ID, input)
	must(err)
	if replay.Revision != saved.Revision {
		t.Fatal("same request was saved twice")
	}
	input.RequestID = studio.NewID()
	if _, err = service.Save(ctx, owner, project.ID, input); !errors.Is(err, studio.ErrConflict) {
		t.Fatalf("stale revision accepted: %v", err)
	}
	input.BaseRevision = saved.Revision
	if _, err = service.Save(ctx, studio.NewID(), project.ID, input); !errors.Is(err, studio.ErrNotFound) {
		t.Fatalf("foreign save accepted: %v", err)
	}
	input.Document.Paths[0].Tracking = "invalid"
	if _, err = service.Save(ctx, owner, project.ID, input); !errors.Is(err, studio.ErrInvalid) {
		t.Fatalf("invalid tracking accepted: %v", err)
	}
	restored, err := service.Get(ctx, owner, project.ID)
	must(err)
	var actual studio.Document
	must(json.Unmarshal(restored.Project.Document, &actual))
	if restored.Project.Revision != saved.Revision || actual.Paths[0].Tracking != "follow" || actual.Paths[0].TargetID != "base/actor" || actual.Paths[0].Points[0][2] != -5 {
		t.Fatal("follow changed after failed save or reload")
	}
}
