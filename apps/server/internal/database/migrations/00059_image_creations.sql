-- +goose Up
CREATE TABLE image_creations (
  id uuid PRIMARY KEY,
  scope_id text NOT NULL REFERENCES resource_scopes(id),
  user_id text NOT NULL REFERENCES users(id),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
  final_version_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX image_creations_history ON image_creations(scope_id, updated_at DESC, id DESC);
CREATE TABLE image_creation_versions (
  id uuid PRIMARY KEY,
  creation_id uuid NOT NULL REFERENCES image_creations(id),
  number integer NOT NULL CHECK (number > 0),
  parent_id uuid REFERENCES image_creation_versions(id),
  user_id text NOT NULL REFERENCES users(id),
  request_id uuid NOT NULL,
  template_id text NOT NULL,
  template_snapshot jsonb NOT NULL CHECK (jsonb_typeof(template_snapshot) = 'object'),
  input jsonb NOT NULL CHECK (jsonb_typeof(input) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (creation_id, number),
  UNIQUE (user_id, request_id)
);
ALTER TABLE image_creations ADD CONSTRAINT image_creations_final FOREIGN KEY (final_version_id)
  REFERENCES image_creation_versions(id) DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE image_creation_slots (
  version_id uuid NOT NULL REFERENCES image_creation_versions(id),
  position integer NOT NULL CHECK (position BETWEEN 1 AND 12),
  task_id uuid NOT NULL REFERENCES image_tasks(id),
  PRIMARY KEY (version_id, position)
);
CREATE INDEX image_creation_slots_task ON image_creation_slots(task_id);
CREATE TABLE image_creation_drafts (
  user_id text NOT NULL REFERENCES users(id),
  scope_id text NOT NULL REFERENCES resource_scopes(id),
  context text NOT NULL,
  revision bigint NOT NULL CHECK (revision > 0),
  data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, scope_id, context)
);
-- +goose StatementBegin
CREATE FUNCTION protect_image_creation_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'image creation versions are immutable';
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER image_creation_version_immutable BEFORE UPDATE OR DELETE ON image_creation_versions
  FOR EACH ROW EXECUTE FUNCTION protect_image_creation_version();
CREATE TRIGGER image_creation_slot_immutable BEFORE UPDATE OR DELETE ON image_creation_slots
  FOR EACH ROW EXECUTE FUNCTION protect_image_creation_version();

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM image_creations) OR EXISTS (SELECT 1 FROM image_creation_drafts) THEN
    RAISE EXCEPTION 'saved image creations prevent rollback';
  END IF;
END $$;
-- +goose StatementEnd
DROP TABLE image_creation_drafts;
DROP TABLE image_creation_slots;
ALTER TABLE image_creations DROP CONSTRAINT image_creations_final;
DROP TABLE image_creation_versions;
DROP TABLE image_creations;
DROP FUNCTION protect_image_creation_version();
