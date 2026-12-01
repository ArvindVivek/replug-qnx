#!/usr/bin/env bash
# Host gate capture. Runs the host gate several times and prints the machine,
# the tool versions and the real counts of every run, for evidence/.
#
#   scripts/host-gate.sh [runs] > evidence/host-gate-<machine>.txt
#
# With make and a C compiler it runs `make test` (all four stages) each time.
# Without them (plain Windows with only Node) it runs the stages that need no
# C build: the typecheck and the TypeScript tests. Tests that need
# build/rp_tool then fail and the three evcc_demo tests are skipped; the
# output says so instead of hiding it.
#
# Makes no network or API calls. Exit code 0 only if every run was green.

set -u
RUNS="${1:-3}"
cd "$(dirname "$0")/.." || exit 2
LOG="$(mktemp)"
trap 'rm -f "$LOG"' EXIT

ver() { "$@" 2>&1 | head -1; }
count() { # count <label>: the node --test summary number, TAP ("# pass 52") or spec ("ℹ pass 52")
  grep -E "^(#|ℹ) $1 [0-9]+" "$LOG" | tail -1 | grep -oE '[0-9]+$' || echo '?'
}

echo "host gate capture, replug-qnx commit $(git rev-parse --short HEAD)$(git diff --quiet HEAD -- . ':!evidence' || echo ' (with uncommitted changes)')"
echo "date:    $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "machine: $(uname -srm)"
echo "node:    $(ver node --version)"
if command -v make >/dev/null 2>&1; then echo "make:    $(ver make --version)"; else echo "make:    not found"; fi
if command -v "${CC:-cc}" >/dev/null 2>&1; then echo "cc:      $(ver "${CC:-cc}" --version)"; else echo "cc:      not found"; fi
echo "runs:    $RUNS"
echo

bad=0
if command -v make >/dev/null 2>&1 && command -v "${CC:-cc}" >/dev/null 2>&1; then
  echo "mode: full gate (make test: c-test, ts-typecheck, ts-test, killcheck)"
  make clean >/dev/null
  i=1
  while [ "$i" -le "$RUNS" ]; do
    make test >"$LOG" 2>&1
    rc=$?
    core="$(grep -oE '^[0-9]+/[0-9]+ checks passed' "$LOG" | sed -n 1p)"
    evcc="$(grep -oE '^[0-9]+/[0-9]+ checks passed' "$LOG" | sed -n 2p)"
    kill="$(grep -oE '^kill check .*(PASS|FAIL)' "$LOG" | grep -oE '(PASS|FAIL)$' || echo 'not run')"
    echo "run $i: exit $rc; C core ${core:-not run}; C evcc ${evcc:-not run}; TS tests $(count tests) pass $(count pass) fail $(count fail) skipped $(count skipped); fixture kill check $kill"
    if [ "$rc" -ne 0 ]; then
      bad=1
      echo "--- output of failed run $i"
      cat "$LOG"
      echo "---"
    fi
    i=$((i + 1))
  done
  echo
  echo "rp_tool rows: $(build/rp_tool rows | wc -l | tr -d ' ') lines, sha256 $(build/rp_tool rows | sha256sum | cut -d' ' -f1)"
else
  echo "mode: no make or no C compiler, so the C stages (c-test) are NOT run here,"
  echo "      and nothing can build build/rp_tool or build/evcc_demo."
  major="$(node -p 'process.versions.node.split(".")[0]')"
  minor="$(node -p 'process.versions.node.split(".")[1]')"
  if [ "$major" -lt 23 ] || { [ "$major" -eq 23 ] && [ "$minor" -lt 6 ]; }; then
    export NODE_OPTIONS="--experimental-strip-types ${NODE_OPTIONS:-}"
    echo "      node is older than 23.6: NODE_OPTIONS=--experimental-strip-types"
  fi
  [ -x node_modules/.bin/tsc ] || npm install --no-audit --no-fund >/dev/null 2>&1
  node_modules/.bin/tsc --noEmit -p tsconfig.json >"$LOG" 2>&1
  rc=$?
  echo "typecheck (tsc --noEmit): exit $rc"
  [ "$rc" -eq 0 ] || { bad=1; cat "$LOG"; }
  i=1
  while [ "$i" -le "$RUNS" ]; do
    node --disable-warning=ExperimentalWarning --test 'tests/ts/*.test.ts' >"$LOG" 2>&1
    rc=$?
    need="$(grep -c 'rp_tool not built' "$LOG")"
    echo "run $i: exit $rc; TS tests $(count tests) pass $(count pass) fail $(count fail) skipped $(count skipped); failures that say 'rp_tool not built': $need"
    [ "$rc" -eq 0 ] || bad=1
    i=$((i + 1))
  done
  echo
  echo "failed tests (last run):"
  grep -E '^not ok ' "$LOG" | sed 's/^/  /'
  echo "skipped tests (last run):"
  grep -E '^ok .* # SKIP' "$LOG" | sed 's/^/  /'
fi
exit "$bad"
