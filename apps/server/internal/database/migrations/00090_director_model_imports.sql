-- +goose Up
CREATE TABLE director_model_imports (
    asset_id uuid PRIMARY KEY REFERENCES studio_assets(id),
    kind text NOT NULL CHECK (kind IN ('character', 'prop'))
);

-- +goose Down
DROP TABLE director_model_imports;
