-- +goose Up
ALTER TABLE agent_media_requests
    ADD COLUMN crew_run_id uuid REFERENCES agent_runs(id),
    ADD CONSTRAINT agent_image_crew_kind CHECK (crew_run_id IS NULL OR kind = 'image');

-- +goose Down
ALTER TABLE agent_media_requests DROP COLUMN crew_run_id;
