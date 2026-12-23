-- +goose Up
-- Defer the new cross-table checks until commit so existing personal account
-- cascades can delete canvases, tasks, leases and receipts in one transaction.
INSERT INTO resource_scopes(id,kind,user_id) SELECT 'personal:' || id,'personal',id FROM users ON CONFLICT DO NOTHING;
ALTER TABLE canvases ADD COLUMN scope_id text REFERENCES resource_scopes(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE image_tasks ADD COLUMN scope_id text REFERENCES resource_scopes(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE image_assets ADD COLUMN scope_id text REFERENCES resource_scopes(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE video_assets ADD COLUMN scope_id text REFERENCES resource_scopes(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE audio_assets ADD COLUMN scope_id text REFERENCES resource_scopes(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE resource_reservations ADD COLUMN scope_id text REFERENCES resource_scopes(id) DEFERRABLE INITIALLY DEFERRED;
UPDATE canvases SET scope_id='personal:' || owner_id;
UPDATE image_tasks SET scope_id='personal:' || user_id;
UPDATE image_assets SET scope_id='personal:' || user_id;
UPDATE video_assets SET scope_id='personal:' || user_id;
UPDATE audio_assets SET scope_id='personal:' || user_id;
UPDATE resource_reservations SET scope_id='personal:' || user_id;
-- Drain deferred backfill checks before altering these populated tables again.
SET CONSTRAINTS ALL IMMEDIATE;
ALTER TABLE canvases ALTER COLUMN scope_id SET NOT NULL;
ALTER TABLE image_tasks ALTER COLUMN scope_id SET NOT NULL;
ALTER TABLE image_assets ALTER COLUMN scope_id SET NOT NULL;
ALTER TABLE video_assets ALTER COLUMN scope_id SET NOT NULL;
ALTER TABLE audio_assets ALTER COLUMN scope_id SET NOT NULL;
ALTER TABLE resource_reservations ALTER COLUMN scope_id SET NOT NULL;
CREATE INDEX canvases_scope_updated ON canvases(scope_id,updated_at DESC,id DESC);
CREATE INDEX image_tasks_scope_created ON image_tasks(scope_id,kind,created_at DESC,id DESC);
CREATE INDEX image_assets_scope ON image_assets(scope_id);
CREATE INDEX video_assets_scope ON video_assets(scope_id);
CREATE INDEX audio_assets_scope ON audio_assets(scope_id);
CREATE INDEX resource_reservations_scope ON resource_reservations(scope_id);
ALTER TABLE canvases ADD CONSTRAINT canvases_id_scope UNIQUE(id,scope_id);
ALTER TABLE image_tasks ADD CONSTRAINT image_tasks_id_scope UNIQUE(id,scope_id);
ALTER TABLE image_tasks ADD CONSTRAINT task_canvas_scope FOREIGN KEY(canvas_id,scope_id) REFERENCES canvases(id,scope_id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE image_assets ADD CONSTRAINT image_task_scope FOREIGN KEY(task_id,scope_id) REFERENCES image_tasks(id,scope_id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE audio_assets ADD CONSTRAINT audio_task_scope FOREIGN KEY(task_id,scope_id) REFERENCES image_tasks(id,scope_id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE video_assets ADD CONSTRAINT video_task_scope FOREIGN KEY(task_id,scope_id) REFERENCES image_tasks(id,scope_id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE resource_reservations ADD CONSTRAINT reservation_task_scope FOREIGN KEY(task_id,scope_id) REFERENCES image_tasks(id,scope_id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE canvas_edit_leases ADD COLUMN user_id text REFERENCES users(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE canvas_edit_leases ADD COLUMN membership_version bigint NOT NULL DEFAULT 0;
-- Existing page leases cannot be attributed to an actor. Invalidate them rather
-- than granting another member the ability to reuse an unbound session ID.
UPDATE canvas_edit_leases SET session_id=NULL,expires_at=now(),generation=generation+1;
ALTER TABLE canvas_save_requests ADD COLUMN user_id text REFERENCES users(id) DEFERRABLE INITIALLY DEFERRED;
UPDATE canvas_save_requests r SET user_id=c.owner_id FROM canvases c WHERE c.id=r.canvas_id;
SET CONSTRAINTS ALL IMMEDIATE;
ALTER TABLE canvas_save_requests ALTER COLUMN user_id SET NOT NULL;
UPDATE canvas_save_requests r SET response=jsonb_set(jsonb_set(r.response,'{canvas,scopeId}',to_jsonb(c.scope_id)),'{canvas,canEdit}','true'::jsonb) FROM canvases c WHERE c.id=r.canvas_id;

-- +goose Down
ALTER TABLE canvas_save_requests DROP COLUMN user_id;
ALTER TABLE canvas_edit_leases DROP COLUMN membership_version, DROP COLUMN user_id;
ALTER TABLE resource_reservations DROP CONSTRAINT reservation_task_scope;
ALTER TABLE video_assets DROP CONSTRAINT video_task_scope;
ALTER TABLE audio_assets DROP CONSTRAINT audio_task_scope;
ALTER TABLE image_assets DROP CONSTRAINT image_task_scope;
ALTER TABLE image_tasks DROP CONSTRAINT task_canvas_scope;
ALTER TABLE image_tasks DROP CONSTRAINT image_tasks_id_scope;
ALTER TABLE canvases DROP CONSTRAINT canvases_id_scope;
ALTER TABLE resource_reservations DROP COLUMN scope_id;
ALTER TABLE audio_assets DROP COLUMN scope_id;
ALTER TABLE video_assets DROP COLUMN scope_id;
ALTER TABLE image_assets DROP COLUMN scope_id;
ALTER TABLE image_tasks DROP COLUMN scope_id;
ALTER TABLE canvases DROP COLUMN scope_id;
