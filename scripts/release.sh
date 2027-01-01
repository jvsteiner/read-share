#!/usr/bin/env bash
# Tags a version and pushes it. GitHub then builds and publishes the release. Run `make release`.
set -euo pipefail
cd "$(dirname "$0")/.."

fail() {
  echo "$1" >&2
  exit 1
}

version=${1:-}
tag="v$version"
[[ $version =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]] ||
  fail "Usage: make release VERSION=0.2.0"
[[ $(git branch --show-current) == main ]] || fail "Switch to the main branch first."
[[ -z $(git status --porcelain) ]] || fail "Commit or remove your changes first."
git fetch --quiet --tags origin main
git merge-base --is-ancestor origin/main HEAD || fail "Run git pull first. GitHub has newer commits."
git rev-parse --quiet --verify "refs/tags/$tag" >/dev/null && fail "$tag already exists. Pick a new version."

make check

npm version "$version" --no-git-tag-version --allow-same-version >/dev/null
git diff --quiet || git commit --quiet --all --message "Release $tag"
git tag --annotate "$tag" --message "$tag"
git push --quiet --atomic origin main "$tag"
echo "Pushed $tag. GitHub publishes the release in a few minutes."
