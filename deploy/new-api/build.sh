#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")" && pwd)"
version=v1.0.0-rc.52
build_dir="$(mktemp -d)"
trap 'rm -rf "$build_dir"' EXIT
curl --fail --silent --show-error --location "https://codeload.github.com/QuantumNous/new-api/tar.gz/refs/tags/$version" -o "$build_dir/source.tar.gz"
(cd "$build_dir" && echo 'fc33dcb5b15c7b16fd869b7d5d7227ea4be8aab115a1eae65fa52090ac94cc75  source.tar.gz' | shasum -a 256 -c -)
tar -xzf "$build_dir/source.tar.gz" -C "$build_dir"
cd "$build_dir/new-api-${version#v}"
git apply "$root/task-quote.patch"
echo "$version-opengencanvas.1" > VERSION
docker build -t "opengencanvas-new-api:$version-1" .
