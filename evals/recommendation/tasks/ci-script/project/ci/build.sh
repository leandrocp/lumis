#!/usr/bin/env bash
set -euo pipefail

rm -rf public
mkdir -p public/examples

cp site/index.html public/index.html

for file in examples/*; do
  cp "$file" "public/examples/$(basename "$file").txt"
done
