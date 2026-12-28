#!/usr/bin/env bash

# quarto-version.sh

set -euo pipefail

usage() {
  cat << EOF
Usage: $0 [OPTIONS] VERSION

Render the site with another quarto release from PyPI and run the suites
that depend on the quarto version, in a copy of the repo, so docs/ and
_freeze/ keep the usual build. A failed run keeps the copy, with its test
results, and prints where it is. Afterwards uv cache prune removes the
quarto environment.

OPTIONS:
  -h, --help    show this help message
  --no-prune    keep the quarto environment in the uv cache

ARGUMENTS:
  VERSION       a quarto-cli release on PyPI (1.9.36 or later)

EXAMPLES:
  $0 1.9.36
  $0 --no-prune 1.9.36
EOF
}

VERSION=""
PRUNE=true
while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    --no-prune)
      PRUNE=false
      shift
      ;;
    -*)
      echo "error: unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
    *)
      if [[ -n "$VERSION" ]]; then
        echo "error: more than one VERSION: $VERSION, $1" >&2
        usage >&2
        exit 1
      fi
      VERSION=$1
      shift
      ;;
  esac
done
if [[ -z "$VERSION" ]]; then
  echo "error: VERSION is required" >&2
  usage >&2
  exit 1
fi

ROOT=$(git rev-parse --show-toplevel)
WORK=$(mktemp -d "${TMPDIR:-/tmp}/panzoom-$VERSION.XXXXXX")

rsync -rlpt --exclude=.git --exclude=/docs --exclude=/_freeze --exclude=/.quarto \
  "$ROOT/" "$WORK/"
cd "$WORK"
# Below quarto-required, Quarto refuses the extension: lower it in the copy.
perl -pi -e "s/^quarto-required: .*/quarto-required: \">=$VERSION\"/" \
  _extensions/sekoclancy/panzoom/_extension.yml

RESULT=0
# The inner script runs in the copy, with that quarto first on PATH.
# shellcheck disable=SC2016
if uv run --no-project --with "quarto-cli==$VERSION" bash -c '
  set -u
  quarto render || exit 1
  # Quarto 1.7 and earlier print a refusal but exit 0.
  ls docs/examples/*.html >/dev/null || exit 1
  cd tests
  STATUS=0
  for SUITE in test options standalone nojs; do
    npm run "$SUITE" || STATUS=1
  done
  exit $STATUS
'; then
  cd "$ROOT"
  rm -rf "$WORK"
  echo "Quarto $VERSION: all pass."
else
  RESULT=1
  echo "Quarto $VERSION: failed. The copy is kept in $WORK (results in tests/results/)."
fi
echo "Update the table in tests/README.md (Other Quarto versions)."
if [[ "$PRUNE" == true ]]; then
  uv cache prune
fi
exit $RESULT
