#!/bin/sh
# Decides whether Vercel builds lumis-docs or lumis-website for a commit.
#
# Vercel runs this before every build, from the project's directory, through
# the `ignoreCommand` in docs/vercel.json and website/vercel.json. The arguments
# are the paths that project is built from, relative to its directory: `.` for
# docs, and for the website also the skills, themes and samples it imports.
#
# Exit 0 means "ignore this commit" and skips the build; exit 1 builds. That is
# Vercel's convention, and the reverse of the usual "0 means go ahead".
#
# The build is skipped when none of those paths changed since:
#   - production (pushes to main): the commit that is live now
#   - previews (pull requests): the commit the PR branched from on main
#
# Any failure builds, since a skipped deploy is invisible and a wasted one is not.

if [ "${VERCEL_ENV:-}" = production ]; then
  base=${VERCEL_GIT_PREVIOUS_SHA:-HEAD^}
else
  # Vercel clones ten commits, so HEAD's own history has to be fetched too.
  git fetch --quiet --depth=100 https://github.com/leandrocp/lumis.git main "$(git rev-parse HEAD)" || exit 1
  base=$(git merge-base HEAD FETCH_HEAD) || exit 1
fi

git diff --quiet "$base" HEAD -- "$@" && exit 0
exit 1
