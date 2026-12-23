FROM node:24-alpine
WORKDIR /runner
COPY apps/scene-runtime/package.json ./
RUN npm install --omit=dev --ignore-scripts --no-audit --no-fund
COPY apps/scene-runtime/src ./src
USER 65534:65534
ENTRYPOINT ["node", "--max-old-space-size=384", "src/build.mjs"]
