#!/usr/bin/env bash
# simpleafy · the local quality gate. Run it on a Mac before opening a PR.
#
#   scripts/gate.sh             everything
#   scripts/gate.sh --frontend  lint, i18n, typecheck + build, vitest
#   scripts/gate.sh --rust      cargo fmt, clippy, nextest
#
# Optional manual cloud CI runs only the frontend lint / i18n / build steps.
set -eo pipefail

cd "$(git rev-parse --show-toplevel)"

# pnpm lives inside the Node version .nvmrc pins, so switch when it is not on PATH.
if ! command -v pnpm >/dev/null 2>&1; then
  if [ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]; then
    set +u
    . "${NVM_DIR:-$HOME/.nvm}/nvm.sh"
    nvm use >/dev/null
    set -u
  fi
fi
if [ -s "$HOME/.cargo/env" ]; then
  . "$HOME/.cargo/env"
fi

# Keep the machine cool. The rule on this project is "slow is fine, hot is not":
# a full-workspace clippy/nextest run otherwise uses every core and the fans never
# stop. Cargo build jobs come from the committed .cargo/config.toml, so they apply to
# every cargo invocation and not just this script; what is left here is the test-side
# limits and the nice level, so the gate finishes slowly instead of cooking the laptop.
# Raise them only when you accept the heat:
#   CARGO_BUILD_JOBS=6 VITEST_WORKERS=3 SIMPLEAFY_TEST_THREADS=6 scripts/gate.sh
VITEST_WORKERS="${VITEST_WORKERS:-2}"
export SIMPLEAFY_TEST_THREADS="${SIMPLEAFY_TEST_THREADS:-3}"

# Nice the heavy steps so anything else on the machine stays responsive.
if command -v nice >/dev/null 2>&1; then
  NICE="nice -n 10"
else
  NICE=""
fi

run_frontend=1
run_rust=1
case "${1:-}" in
  --frontend) run_rust=0 ;;
  --rust) run_frontend=0 ;;
  "") ;;
  *) echo "usage: scripts/gate.sh [--frontend|--rust]" >&2; exit 2 ;;
esac

step() { printf '\n\033[1m-> %s\033[0m\n' "$1"; STEP_START=$SECONDS; }
elapsed() { printf '\033[2m   %s took %ss\033[0m\n' "$1" "$((SECONDS - STEP_START))"; }

if [ "$run_frontend" = 1 ]; then
  command -v pnpm >/dev/null 2>&1 || { echo "pnpm not found. Run 'nvm use' in this repo first." >&2; exit 1; }
  step "lint"
  pnpm lint
  elapsed lint
  step "i18n types"
  pnpm i18n:types:check
  elapsed "i18n types"
  step "i18n catalogs"
  pnpm i18n:validate
  elapsed "i18n catalogs"
  step "typecheck + build"
  NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=6144}" $NICE pnpm build
  elapsed "typecheck + build"
  step "tests (vitest)"
  $NICE pnpm exec vitest run --maxWorkers="$VITEST_WORKERS"
  elapsed vitest
fi

if [ "$run_rust" = 1 ]; then
  command -v cargo >/dev/null 2>&1 || { echo "cargo not found. Install rustup: https://rustup.rs" >&2; exit 1; }
  command -v cargo-nextest >/dev/null 2>&1 || { echo "cargo-nextest not found. Install it with: cargo install cargo-nextest --locked" >&2; exit 1; }
  step "cargo fmt"
  cargo fmt --all -- --check
  elapsed "cargo fmt"
  step "cargo clippy"
  $NICE cargo clippy --workspace --all-targets -- -D warnings
  elapsed clippy
  step "cargo nextest"
  $NICE python3 scripts/run-nextest.py workspace
  elapsed nextest
fi

printf '\n\033[32m gate passed\033[0m\n'
