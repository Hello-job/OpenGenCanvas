FROM golang:1.26-alpine AS build
WORKDIR /src
COPY apps/server/go.mod apps/server/go.sum ./
RUN go mod download
COPY apps/server/ ./
RUN CGO_ENABLED=0 go build -trimpath -o /opengencanvas ./cmd/opengencanvas

FROM node:24-alpine AS agent-build
WORKDIR /runtime
RUN npm install -g pnpm@10.28.2
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/agent-runtime/package.json apps/agent-runtime/package.json
COPY packages/contracts/package.json packages/contracts/package.json
RUN pnpm install --frozen-lockfile --filter @opengencanvas/agent-runtime...
COPY apps/agent-runtime/ apps/agent-runtime/
COPY packages/contracts/ packages/contracts/
RUN pnpm --filter @opengencanvas/agent-runtime build

FROM node:24-alpine
RUN apk add --no-cache ca-certificates ffmpeg docker-cli && addgroup -g 10001 app && adduser -D -u 10001 -G app app
COPY --from=build /opengencanvas /usr/local/bin/opengencanvas
COPY --from=agent-build /runtime/node_modules /runtime/node_modules
COPY --from=agent-build /runtime/apps/agent-runtime /runtime/apps/agent-runtime
COPY --from=agent-build /runtime/packages/contracts /runtime/packages/contracts
ENV AGENT_NODE_BIN=/usr/local/bin/node AGENT_RUNTIME_PATH=/runtime/apps/agent-runtime/dist/index.js
RUN mkdir -p /data/media && chown app:app /data/media
USER app
EXPOSE 8080
ENTRYPOINT ["opengencanvas"]
CMD ["serve"]
