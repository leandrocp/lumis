#!/bin/sh
# Vercel's Ignored Build Step: exit 0 skips the build, exit 1 builds.
# Any failure builds, since a skipped deploy is invisible and a wasted one is not.

if [ "${VERCEL_ENV:-}" = production ]; then
  base=${VERCEL_GIT_PREVIOUS_SHA:-HEAD^}
else
  git fetch --quiet --depth=100 https://github.com/leandrocp/lumis.git main || exit 1
  base=$(git merge-base HEAD FETCH_HEAD) || exit 1
fi

git diff --quiet "$base" HEAD -- "$@" && exit 0
exit 1
