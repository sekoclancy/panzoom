#!/usr/bin/env bash
# Renders the site with another Quarto release from PyPI and runs the suites
# that depend on the Quarto version, in a copy of the repo, so docs/ and
# _freeze/ keep the usual build. A failed run keeps the copy, with its test
# results, and prints where it is.
#
# Usage: tools/quarto-version.sh 1.8.27
set -euo pipefail
v=${1:?usage: tools/quarto-version.sh VERSION}
root=$(git rev-parse --show-toplevel)
w=$(mktemp -d "${TMPDIR:-/tmp}/panzoom-$v.XXXXXX")

rsync -rlpt --exclude=.git --exclude=/docs --exclude=/_freeze --exclude=/.quarto \
  "$root/" "$w/"
cd "$w"
# Below quarto-required, Quarto refuses the extension: lower it in the copy.
perl -pi -e "s/^quarto-required: .*/quarto-required: \">=$v\"/" \
  _extensions/sekoclancy/panzoom/_extension.yml

result=0
# The inner script runs in the copy, with that quarto first on PATH.
# shellcheck disable=SC2016
if uv run --no-project --with "quarto-cli==$v" bash -c '
  set -u
  quarto render || exit 1
  # Quarto 1.7 and earlier print a refusal but exit 0.
  ls docs/examples/*.html >/dev/null || exit 1
  cd tests
  status=0
  for suite in test options standalone nojs; do
    npm run "$suite" || status=1
  done
  exit $status
'; then
  cd "$root"
  rm -rf "$w"
  echo "Quarto $v: all pass."
else
  result=1
  echo "Quarto $v: failed. The copy is kept in $w (results in tests/results/)."
fi
echo "Update the table in tests/README.md (Other Quarto versions)."
echo "uv cache prune removes the Quarto environment (about 1.3 GB)."
exit $result
