#!/usr/bin/env bash
# simpleafy · the local quality gate. Run it on a Mac before opening a PR.
#
#   scripts/gate.sh             everything
#   scripts/gate.sh --frontend  lint, i18n, typecheck + build, vitest
#   scripts/gate.sh --rust      cargo fmt, clippy, nextest
#
# Cloud CI runs only the fast frontend half's lint / i18n / build steps.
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

# Keep the machine cool: a full-workspace clippy/nextest run otherwise uses every
# core and the fans never stop. Override with CARGO_BUILD_JOBS / VITEST_WORKERS /
# SIMPLEAFY_TEST_THREADS when you want it faster and do not mind the heat.
export CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-4}"
VITEST_WORKERS="${VITEST_WORKERS:-3}"
export SIMPLEAFY_TEST_THREADS="${SIMPLEAFY_TEST_THREADS:-4}"

run_frontend=1
run_rust=1
case "${1:-}" in
  --frontend) run_rust=0 ;;
  --rust) run_frontend=0 ;;
  "") ;;
  *) echo "usage: scripts/gate.sh [--frontend|--rust]" >&2; exit 2 ;;
esac

step() { printf '\n\033[1m-> %s\033[0m\n' "$1"; }

if [ "$run_frontend" = 1 ]; then
  command -v pnpm >/dev/null 2>&1 || { echo "pnpm not found. Run 'nvm use' in this repo first." >&2; exit 1; }
  step "lint"
  pnpm lint
  step "i18n types"
  pnpm i18n:types:check
  step "i18n catalogs"
  pnpm i18n:validate
  step "typecheck + build"
  NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=6144}" pnpm build
  step "tests (vitest)"
  pnpm exec vitest run --maxWorkers="$VITEST_WORKERS"
fi

if [ "$run_rust" = 1 ]; then
  command -v cargo >/dev/null 2>&1 || { echo "cargo not found. Install rustup: https://rustup.rs" >&2; exit 1; }
  command -v cargo-nextest >/dev/null 2>&1 || { echo "cargo-nextest not found. Install it with: cargo install cargo-nextest --locked" >&2; exit 1; }
  step "cargo fmt"
  cargo fmt --all -- --check
  step "cargo clippy"
  cargo clippy --workspace --all-targets -- -D warnings
  step "cargo nextest"
  python3 scripts/run-nextest.py workspace
fi

printf '\n\033[32m gate passed\033[0m\n'
