-- +goose Up
CREATE TABLE sales_groups (
 id text PRIMARY KEY, name text NOT NULL UNIQUE, version bigint NOT NULL CHECK(version>0),
 all_channels boolean NOT NULL, channels jsonb NOT NULL, multiplier_bps bigint NOT NULL CHECK(multiplier_bps BETWEEN 1 AND 1000000),
 models jsonb NOT NULL, points_per_cny text NOT NULL, points_per_usd text NOT NULL
);
INSERT INTO sales_groups VALUES ('default','默认',1,true,'[]',10000,'{}','','');
CREATE TABLE sales_members (
 user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 group_id text NOT NULL REFERENCES sales_groups(id), version bigint NOT NULL CHECK(version>0)
);
CREATE INDEX sales_members_group ON sales_members(group_id);
CREATE TABLE sales_changes (
 id bigserial PRIMARY KEY, actor_id text NOT NULL, subject text NOT NULL,
 revision jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
-- +goose Down
DROP TABLE sales_changes,sales_members,sales_groups;
