#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
source "$ROOT/scripts/e2e-specs.sh"

failures=0

check() {
  local name="$1" want="$2" got="$3"
  if [[ "$got" == "$want" ]]; then
    echo "ok   $name"
  else
    echo "FAIL $name: expected '$want', got '$got'" >&2
    failures=$((failures + 1))
  fi
}

SEED='{"oleafly.dictionary.locale":"en_US","oleafly.spellcheck":"1","oleafly.harper":"1","oleafly.appZoom":null,"oleafly.preview.detached.*":null}'

check "an ordinary spec seeds the dictionary, spellcheck and zoom defaults" "$SEED" \
  "$(e2e_launch_seed_for e2e/tests/21-library.spec.ts)"
check "a run without a spec seeds the same defaults" "$SEED" \
  "$(e2e_launch_seed_for "")"

launch_values() {
  SEED="$(e2e_launch_seed_for "$1")" node -e '
    const seed = JSON.parse(process.env.SEED);
    process.stdout.write([seed["oleafly.dictionary.locale"], seed["oleafly.harper"], String(seed["oleafly.appZoom"]), String(seed["oleafly.preview.detached.*"])].join(","));
  ' 2>&1 || true
}

check "an ordinary spec keeps the dictionary and zoom seed" "en_US,1,null,null" \
  "$(launch_values e2e/tests/21-library.spec.ts)"

if ((failures > 0)); then
  echo "$failures e2e spec selection check(s) failed" >&2
  exit 1
fi
echo "all e2e spec selection checks passed"
