-include .env
export

.PHONY: test-agent-harness env install dev api build test test-integration check lint lint-fix format format-check db-local db-stop migrate smoke generate compose-up compose-down admin-init admin-recover test-auth studio-sandbox skill-sandbox
env:
	node scripts/init-env.mjs
install:
	pnpm install --frozen-lockfile
	cd apps/server && go mod download
	pnpm go:setup
dev:
	pnpm dev

AGENT_CLI_BIN_DIR ?= $(HOME)/.local/bin

.PHONY: dev-web dev-admin build-web build-admin agent-cli install-agent-cli
dev-web:
	pnpm dev:web
dev-admin:
	pnpm dev:admin
build-web:
	pnpm build:web
build-admin:
	pnpm build:admin
api:
	pnpm --filter @openmera/agent-runtime build
	cd apps/server && AGENT_RUNTIME_PATH="$${AGENT_RUNTIME_PATH:-../agent-runtime/dist/index.js}" go run ./cmd/openmera serve
build:
	pnpm build
	mkdir -p .runtime
	cd apps/server && go build -o ../../.runtime/openmera ./cmd/openmera
agent-cli:
	mkdir -p .runtime
	cd apps/server && go build -o ../../.runtime/openmera-agent ./cmd/openmera-agent
install-agent-cli: agent-cli
	mkdir -p "$(AGENT_CLI_BIN_DIR)"
	install -m 755 .runtime/openmera-agent "$(AGENT_CLI_BIN_DIR)/openmera-agent"
studio-sandbox:
	docker build -f apps/scene-runtime/Dockerfile -t openmera-scene-runtime:local .
test:
	pnpm test
	cd apps/server && go test ./... ./internal/httpapi/__test__
test-agent-harness:
	python3 tests/integration/test-agent-harness.py --core

check:
	pnpm check
	cd apps/server && go test ./... ./internal/httpapi/__test__ && go vet ./... ./internal/httpapi/__test__
	$(MAKE) test-agent-harness

lint:
	pnpm lint

lint-fix:
	pnpm lint:fix

format:
	pnpm format

format-check:
	pnpm format:check
db-local:
	bash scripts/local-db.sh start
db-stop:
	bash scripts/local-db.sh stop
migrate:
	cd apps/server && go run ./cmd/openmera migrate
smoke:
	cd apps/server && go run ./cmd/openmera smoke
test-integration:
	cd apps/server && TEST_DATABASE_URL="$$DATABASE_URL" go test ./internal/jobs -run TestRiver -count=1 -v
generate:
	pnpm contracts
compose-up:
	docker compose up --build -d
compose-down:
	docker compose down

admin-init:
	cd apps/server && go run ./cmd/openmera admin init --email "$$ADMIN_EMAIL"
admin-recover:
	cd apps/server && go run ./cmd/openmera admin recover --email "$$ADMIN_EMAIL"
test-auth:
	python3 tests/integration/test-auth.py

.PHONY: test-teams
test-teams:
	python3 tests/integration/test-teams.py

.PHONY: test-resource-scopes
test-resource-scopes:
	python3 tests/integration/test-resource-scopes.py

.PHONY: test-credits
test-credits:
	python3 tests/integration/test-credits.py

.PHONY: test-credit-execution
test-credit-execution:
	python3 tests/integration/test-credit-execution.py

.PHONY: realtime-local realtime-stop test-canvas-collaboration
realtime-local:
	python3 scripts/realtime-local.py
realtime-stop:
	python3 scripts/realtime-local.py --stop
test-canvas-collaboration:
	python3 tests/integration/test-canvas-collaboration.py

skill-sandbox:
	docker build -t openmera-skill-runtime:local apps/skill-runtime

.PHONY: new-api-up new-api-models
new-api-up: env
	docker compose up -d --wait new-api

new-api-models:
	cd apps/server && go run ./cmd/openmera gateway-models

.PHONY: recharge-sandbox gateway-sandbox
gateway-sandbox: env
	python3 -B scripts/recharge-sandbox.py --gateway

recharge-sandbox: env
	python3 scripts/recharge-sandbox.py
