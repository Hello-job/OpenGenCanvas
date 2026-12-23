-- +goose Up
CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE agent_memory_settings (
 id integer PRIMARY KEY CHECK (id = 1),
 version bigint NOT NULL DEFAULT 1,
 enabled boolean NOT NULL DEFAULT false,
 extraction_model_id text NOT NULL DEFAULT '',
 embedding_connection_id text NOT NULL DEFAULT '',
 embedding_model text NOT NULL DEFAULT '',
 embedding_dimensions integer NOT NULL DEFAULT 1536 CHECK (embedding_dimensions BETWEEN 1 AND 4096),
 updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO agent_memory_settings(id) VALUES (1);
CREATE TABLE agent_compactions (
 id bigserial PRIMARY KEY,
 session_id uuid NOT NULL REFERENCES agent_sessions(id) ON DELETE CASCADE,
 run_id uuid NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
 first_kept_message_id bigint NOT NULL REFERENCES agent_messages(id) ON DELETE CASCADE,
 encrypted_summary bytea NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_compactions_session ON agent_compactions(session_id, id DESC);
CREATE TABLE agent_memory_operations (
 id uuid PRIMARY KEY,
 run_id uuid NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
 action text NOT NULL CHECK (action IN ('search','add')),
 status text NOT NULL CHECK (status IN ('running','completed','failed')),
 encrypted_result bytea,
 error_code text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(run_id, action)
);
CREATE TABLE agent_memory_calls (
 id bigserial PRIMARY KEY,
 operation_id uuid NOT NULL REFERENCES agent_memory_operations(id) ON DELETE CASCADE,
 connection_id uuid NOT NULL REFERENCES provider_connections(id),
 usage jsonb,
 kind text NOT NULL CHECK (kind IN ('llm','embedding')),
 status text NOT NULL CHECK (status IN ('sending','completed','rejected')),
 created_at timestamptz NOT NULL DEFAULT now()
);
-- Mem0 OSS pgvector's native schema. Goose owns DDL; no second memory implementation.
-- Unbounded vectors permit embedding namespaces to coexist; queries always filter namespace.
CREATE TABLE openmera_memories(id uuid PRIMARY KEY, vector vector, payload jsonb);
CREATE TABLE openmera_memories_entities(id uuid PRIMARY KEY, vector vector, payload jsonb);
CREATE TABLE memory_migrations(id serial PRIMARY KEY, user_id text NOT NULL UNIQUE);
CREATE INDEX openmera_memories_scope ON openmera_memories ((payload->>'user_id'));
CREATE INDEX openmera_memories_entities_scope ON openmera_memories_entities ((payload->>'user_id'));

-- +goose Down
DROP TABLE openmera_memories_entities, openmera_memories, memory_migrations;
DROP TABLE agent_memory_calls, agent_memory_operations, agent_compactions, agent_memory_settings;
-- The extension may be shared by other applications; keep it installed.
