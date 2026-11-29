#!/usr/bin/env bash
# Builds the GitHub Pages site and publishes it as one commit on the gh-pages branch
# (Pages settings: Deploy from a branch → gh-pages, / (root)). The site is a build of the commit
# currently checked out; the commit message records which one.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SITE="$ROOT/pages-site"
"$ROOT/scripts/build-pages.sh" "$SITE"
SOURCE="$(git -C "$ROOT" rev-parse --short HEAD)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
cp -a "$SITE/." "$WORK/"
cd "$WORK"
git init -q -b gh-pages
git add -A
git -c user.name="${GIT_AUTHOR_NAME:-Drippy Beats}" -c user.email="${GIT_AUTHOR_EMAIL:-nicholas@localhost}" \
    commit -q -m "Deploy Drippy Beats ${SOURCE} to GitHub Pages"
git push -f "$(git -C "$ROOT" remote get-url origin)" gh-pages:gh-pages
echo "Deployed ${SOURCE} → https://mrmanifesting.github.io/drippy-beats/"
