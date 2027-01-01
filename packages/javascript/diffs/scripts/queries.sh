#!/bin/sh
# Writes packages/javascript/queries from the queries of this checkout. That
# package is temporary: it stands in for the next release of @lumis-sh/queries.
# Delete it, this script and the override in pnpm-workspace.yaml before the branch
# goes to main.
set -eu

# The last release, which has the queries of the parsers that are on npm.
published=0.26.7
next=0.26.8

cd "$(dirname "$0")/../../../.."
folder=$(mktemp -d)
trap 'rm -rf "$folder"' EXIT
npm pack --silent --pack-destination "$folder" "@lumis-sh/queries@$published"
tar -xzf "$folder/lumis-sh-queries-$published.tgz" -C "$folder"
cargo run -q --manifest-path crates/dev/Cargo.toml -- \
  stage-queries --version "$next" --published "$folder/package/queries"
rm -rf packages/javascript/queries
cp -R tmp/wasm/queries/npm packages/javascript/queries
