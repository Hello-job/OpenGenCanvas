FROM node:24-alpine AS build
WORKDIR /app
RUN npm install -g pnpm@10.28.2
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/web/package.json apps/web/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/ui/package.json packages/ui/package.json
COPY packages/client/package.json packages/client/package.json
RUN pnpm install --frozen-lockfile
COPY apps/web/ apps/web/
COPY apps/server/internal/canvas/cinema_styles.json apps/server/internal/canvas/cinema_styles.json
COPY apps/server/internal/canvas/cinema_video.json apps/server/internal/canvas/cinema_video.json
COPY packages/contracts/ packages/contracts/
COPY packages/ui/ packages/ui/
COPY packages/client/ packages/client/
COPY scripts/sync-ui-assets.mjs scripts/sync-ui-assets.mjs
ARG PUBLIC_URL
ARG ADMIN_PUBLIC_URL
RUN PUBLIC_URL="$PUBLIC_URL" ADMIN_PUBLIC_URL="$ADMIN_PUBLIC_URL" pnpm --filter @opengencanvas/web build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/apps/web/.output .output
USER node
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
