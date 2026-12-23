-- +goose Up
-- A shared model identity is assigned explicitly. Names/aliases are not evidence
-- of equivalence. Existing endpoint ids remain intact for orders and workflows.
CREATE TABLE gateway_models (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE published_models ADD COLUMN gateway_model_id uuid REFERENCES gateway_models(id);
INSERT INTO gateway_models(id,name)
    SELECT id,name FROM published_models WHERE connection_id IS NOT NULL;
UPDATE published_models SET gateway_model_id=id WHERE connection_id IS NOT NULL;
-- +goose StatementBegin
CREATE FUNCTION gateway_model_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.connection_id IS NOT NULL AND NEW.gateway_model_id IS NULL THEN
        INSERT INTO gateway_models(name) VALUES (NEW.name) RETURNING id INTO NEW.gateway_model_id;
    END IF;
    RETURN NEW;
END $$;
-- +goose StatementEnd
CREATE TRIGGER create_gateway_identity BEFORE INSERT ON published_models
    FOR EACH ROW EXECUTE FUNCTION gateway_model_identity();
ALTER TABLE published_models ADD CONSTRAINT endpoint_has_gateway_identity
    CHECK ((connection_id IS NULL) = (gateway_model_id IS NULL));
CREATE INDEX gateway_model_endpoints ON published_models(gateway_model_id);

-- One Mera listing per selectable endpoint. Other consumers own their own
-- offers. Logical routes already have an independent publication lifecycle.
CREATE TABLE retail_listings (
    model_id uuid PRIMARY KEY REFERENCES published_models(id),
    version bigint NOT NULL CHECK(version>0),
    enabled boolean NOT NULL,
    updated_by text REFERENCES users(id),
    updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO retail_listings(model_id,version,enabled)
    SELECT m.id,1,true FROM published_models m
    JOIN provider_connections c ON c.id=m.connection_id
    JOIN model_price_books b ON b.model_id=m.id AND b.revision_id IS NOT NULL
    WHERE m.direct_visible AND m.enabled AND m.archived_at IS NULL
      AND c.enabled AND c.deleted_at IS NULL;
ALTER TABLE published_models DROP COLUMN direct_visible;

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
    RAISE EXCEPTION 'Restore a pre-cutover backup. Gateway identities and retail listings cannot be merged losslessly.';
END $$;
-- +goose StatementEnd
