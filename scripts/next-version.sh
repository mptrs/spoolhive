#!/usr/bin/env bash
# Works out which version the current commit is, from the git tags and the
# branches merged since the last one. Prints key=value lines for GITHUB_OUTPUT:
#
#   version   what the app should call itself, without the v
#   previous  the last release tag, empty before the first release
#   release   true when this commit should become a new release
#
# A merged major/* branch bumps the major version, feature/* the minor, and
# anything else the patch. Needs the full history and tags to be checked out.
set -euo pipefail

previous=$(git describe --tags --abbrev=0 --match 'v[0-9]*.[0-9]*.[0-9]*' 2>/dev/null || true)

if [[ -z $previous ]]; then
  version=1.0.0
  release=true
# Inventory saves, docs and workflow edits do not change the app itself.
elif git diff --quiet "$previous" HEAD -- . \
  ':!data/inventory.json' ':!*.md' ':!.github' ':!.claude' ':!.gitignore' ':!scripts/next-version.sh'; then
  version=${previous#v}
  release=false
else
  IFS=. read -r major minor patch <<<"${previous#v}"
  # First-parent: only what landed on main, not merges inside a branch.
  merges=$(git log --first-parent --format=%s "$previous..HEAD")
  if grep -qE '^Merge pull request #[0-9]+ from [^/]+/major/' <<<"$merges"; then
    version=$((major + 1)).0.0
  elif grep -qE '^Merge pull request #[0-9]+ from [^/]+/feature/' <<<"$merges"; then
    version=$major.$((minor + 1)).0
  else
    version=$major.$minor.$((patch + 1))
  fi
  release=true
fi

echo "version=$version"
echo "previous=$previous"
echo "release=$release"
