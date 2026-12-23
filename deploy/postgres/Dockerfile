# Keep the existing PostgreSQL major version and Alpine locale behavior.
FROM postgres:17-alpine
RUN apk add --no-cache --virtual .vector-build build-base git \
 && git clone --depth 1 --branch v0.8.7 https://github.com/pgvector/pgvector.git /tmp/pgvector \
 && test "$(git -C /tmp/pgvector rev-parse HEAD)" = f37c13f68b57d2c3472b2214fbcff699d6d34876 \
 && make -C /tmp/pgvector with_llvm=no \
 && make -C /tmp/pgvector with_llvm=no install \
 && rm -rf /tmp/pgvector \
 && apk del .vector-build
