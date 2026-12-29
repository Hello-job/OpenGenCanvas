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

func TestChoreographyPersistence(t *testing.T) {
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
	project, err := service.Create(ctx, owner, studio.NewID(), "Blocking fixture")
	must(err)
	doc := studio.EmptyDocument()
	doc.Entities = []studio.Entity{{ID: "actor", Kind: "box", Name: "Actor", Transform: studio.Transform{Position: studio.Vec3{0, 0, 0}, Rotation: studio.Vec3{0, 0, 0}, Scale: studio.Vec3{1, 2, 1}}, Color: "#cccccc", Visible: true}}
	doc, err = studio.PrepareCameraPlan(doc, studio.CameraPlan{SubjectID: "actor", SubjectMotion: "animated", Framing: "follow", ActorTracks: []studio.ActorTrack{{ID: "walk", ActorID: "actor", Name: "Blocking", FaceMovement: true, Keys: []studio.ActorKey{{Time: 0, Position: studio.Vec3{0, 0, 0}}, {Time: 4, Position: studio.Vec3{0, 0, 8}}, {Time: 6, Position: studio.Vec3{0, 0, 8}}, {Time: 10, Position: studio.Vec3{8, 0, 8}}}}}, Shots: []studio.PrevisShot{
		{ID: "wide", CameraID: "wide", Name: "Wide", Motion: "follow", Position: studio.Vec3{0, 2, -5}, LookAt: studio.Vec3{0, 1, 0}, Duration: 5, ShotSize: "full", FollowSpace: "world"},
		{ID: "close", CameraID: "close", Name: "Close", Motion: "follow", Position: studio.Vec3{3, 2, -5}, LookAt: studio.Vec3{0, 1, 0}, Start: 5, Duration: 5, ShotSize: "close", Height: "eye"},
	}})
	must(err)
	must(studio.ValidateCameraSubjects(doc, studio.CameraPlan{SubjectID: "actor", SubjectMotion: "animated", ActorTracks: doc.ActorTracks}, nil))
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
	input.Document.ActorTracks[0].Keys[1].Time = 0
	if _, err = service.Save(ctx, owner, project.ID, input); !errors.Is(err, studio.ErrInvalid) {
		t.Fatalf("invalid blocking accepted: %v", err)
	}
	restored, err := service.Get(ctx, owner, project.ID)
	must(err)
	var actual studio.Document
	must(json.Unmarshal(restored.Project.Document, &actual))
	if restored.Project.Revision != saved.Revision || len(actual.ActorTracks) != 1 || actual.ActorTracks[0].Keys[1].Time != 4 || actual.Paths[0].ShotSize != "full" || actual.Paths[0].FollowSpace != "world" || len(actual.Shots) != 2 {
		t.Fatal("blocking/cuts changed after failed save or reload")
	}
	input.Document = actual
	input.Document.Shots[1].Start = 4
	if _, err = service.Save(ctx, owner, project.ID, input); !errors.Is(err, studio.ErrInvalid) {
		t.Fatalf("overlapping cuts accepted: %v", err)
	}
	input.Document = actual
	input.Document.ActorTracks[0].ActorID = "missing"
	if _, err = service.Save(ctx, owner, project.ID, input); err == nil {
		t.Fatal("missing actor accepted")
	}
}
