-- +goose Up
UPDATE canvas_edit_leases SET session_id=NULL,user_id=NULL,generation=generation+1,expires_at=clock_timestamp() WHERE canvas_id IN (SELECT id FROM canvases WHERE scope_id LIKE 'team:%');
CREATE TABLE canvas_collaboration_sessions (
 canvas_id uuid NOT NULL REFERENCES canvases(id) ON DELETE CASCADE,
 session_id uuid NOT NULL,
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 membership_version bigint NOT NULL,
 generation bigint NOT NULL CHECK(generation>0),
 expires_at timestamptz NOT NULL,
 PRIMARY KEY(canvas_id,session_id)
);
CREATE INDEX canvas_collaboration_online ON canvas_collaboration_sessions(canvas_id,expires_at);
CREATE TABLE canvas_node_locks (
 canvas_id uuid NOT NULL REFERENCES canvases(id) ON DELETE CASCADE,
 node_id uuid NOT NULL,
 session_id uuid,
 user_id text NOT NULL,
 session_generation bigint NOT NULL,
 generation bigint NOT NULL CHECK(generation>0),
 expires_at timestamptz NOT NULL,
 PRIMARY KEY(canvas_id,node_id)
);
CREATE TABLE canvas_entity_versions (
 canvas_id uuid NOT NULL REFERENCES canvases(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('node','edge')),
 entity_id uuid NOT NULL,
 version bigint NOT NULL CHECK(version>0),
 deleted boolean NOT NULL DEFAULT false,
 PRIMARY KEY(canvas_id,kind,entity_id)
);
INSERT INTO canvas_entity_versions(canvas_id,kind,entity_id,version) SELECT canvas_id,'node',id,1 FROM canvas_nodes;
INSERT INTO canvas_entity_versions(canvas_id,kind,entity_id,version) SELECT canvas_id,'edge',id,1 FROM canvas_edges;
CREATE TABLE canvas_change_events (
 canvas_id uuid NOT NULL REFERENCES canvases(id) ON DELETE CASCADE,
 revision bigint NOT NULL,
 payload jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(canvas_id,revision)
);
-- Native Centrifugo PostgreSQL outbox contract. Only committed invalidations
-- cross the socket; document data is read through authorized Go endpoints.
CREATE TABLE centrifugo_outbox (
 id bigserial PRIMARY KEY,
 method text NOT NULL,
 payload jsonb NOT NULL,
 partition integer NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now()
);
-- +goose StatementBegin
CREATE FUNCTION canvas_collaboration_revoke() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target_user text;
BEGIN
 IF TG_TABLE_NAME='users' THEN
  IF NEW.disabled IS NOT DISTINCT FROM OLD.disabled THEN RETURN NEW; END IF;
  target_user:=NEW.id;
 ELSIF TG_TABLE_NAME='team_members' THEN
  IF ROW(NEW.version,NEW.active,NEW.role) IS NOT DISTINCT FROM ROW(OLD.version,OLD.active,OLD.role) THEN RETURN NEW; END IF;
  target_user:=NEW.user_id;
 ELSE
  IF ROW(NEW.owner_user_id,NEW.archived) IS NOT DISTINCT FROM ROW(OLD.owner_user_id,OLD.archived) THEN RETURN NEW; END IF;
  INSERT INTO centrifugo_outbox(method,payload)
   SELECT 'disconnect',jsonb_build_object('user',s.user_id,'disconnect',jsonb_build_object('code',3001,'reason','canvas_access_changed'))
   FROM canvas_collaboration_sessions s JOIN canvases c ON c.id=s.canvas_id
   WHERE c.scope_id='team:'||NEW.id::text AND s.expires_at>clock_timestamp();
  UPDATE canvas_collaboration_sessions s SET expires_at=clock_timestamp() FROM canvases c
   WHERE c.id=s.canvas_id AND c.scope_id='team:'||NEW.id::text;
  RETURN NEW;
 END IF;
 INSERT INTO centrifugo_outbox(method,payload) VALUES('disconnect',jsonb_build_object('user',target_user,'disconnect',jsonb_build_object('code',3001,'reason','canvas_access_changed')));
 IF TG_TABLE_NAME='team_members' THEN
  UPDATE canvas_collaboration_sessions s SET expires_at=clock_timestamp() FROM canvases c
   WHERE c.id=s.canvas_id AND s.user_id=target_user AND c.scope_id='team:'||NEW.team_id::text;
 ELSE
  UPDATE canvas_collaboration_sessions SET expires_at=clock_timestamp() WHERE user_id=target_user;
 END IF;
 RETURN NEW;
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER canvas_collaboration_member_revoke AFTER UPDATE ON team_members FOR EACH ROW EXECUTE FUNCTION canvas_collaboration_revoke();
CREATE TRIGGER canvas_collaboration_team_revoke AFTER UPDATE ON teams FOR EACH ROW EXECUTE FUNCTION canvas_collaboration_revoke();
CREATE TRIGGER canvas_collaboration_account_revoke AFTER UPDATE ON users FOR EACH ROW EXECUTE FUNCTION canvas_collaboration_revoke();

-- +goose Down
DROP TRIGGER canvas_collaboration_account_revoke ON users;
DROP TRIGGER canvas_collaboration_team_revoke ON teams;
DROP TRIGGER canvas_collaboration_member_revoke ON team_members;
DROP FUNCTION canvas_collaboration_revoke();
DROP TABLE centrifugo_outbox;
DROP TABLE canvas_change_events;
DROP TABLE canvas_entity_versions;
DROP TABLE canvas_node_locks;
DROP TABLE canvas_collaboration_sessions;
