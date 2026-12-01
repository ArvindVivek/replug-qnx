#!/usr/bin/env bash
# Rehearsal for build plan task 37 without a QNX guest. Runs the Linux twin of
# evccd (build/evcc_demo) against a charger simulator and a planner bridge
# that listen on ANOTHER machine, and compares the log with the all-loopback
# replay. It proves the two host programs, their ports and the firewall
# before the QNX guest takes the twin's place. It is not a QNX result.
#
# On the other machine (for example plain Windows), in the repo folder:
#   node host/sim/secc-server.ts --fault F01 --host 0.0.0.0
#   node host/bridge/planner-bridge.ts --mode fixture --case F01 --host 0.0.0.0
#   (node older than 23.6: set NODE_OPTIONS=--experimental-strip-types first)
#
# Here (Linux or WSL, after `make build/evcc_demo`):
#   scripts/twin-crosshost.sh [host] [case]
# The default host is the default gateway, which in WSL2 is the Windows host.

set -u
cd "$(dirname "$0")/.." || exit 2
HOST="${1:-$(ip route show default | awk '{print $3; exit}')}"
CASE="${2:-F01}"
[ -x build/evcc_demo ] || { echo 'run "make build/evcc_demo" first'; exit 2; }
NODE_FLAGS="--disable-warning=ExperimentalWarning"
D="$(mktemp -d)"
trap 'rm -rf "$D"' EXIT

echo "twin cross-host rehearsal, replug-qnx commit $(git rev-parse --short HEAD)"
echo "date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "twin: $(uname -srm); simulator and bridge on $HOST, ports 15118 and 15119; case $CASE"
echo

# shellcheck disable=SC2086
node $NODE_FLAGS host/demo/replay.ts --case "$CASE" --emit-config >"$D/evcc.conf" || exit 2
: >"$D/history"
timeout 30 build/evcc_demo --config "$D/evcc.conf" --history "$D/history" \
  --sim-host "$HOST" --sim-port 15118 --bridge-host "$HOST" --bridge-port 15119 \
  --date 2026-12-01 >"$D/cross.out" 2>&1
rc=$?
cat "$D/cross.out"
echo
echo "twin exit code: $rc"
# shellcheck disable=SC2086
node $NODE_FLAGS host/demo/replay.ts --case "$CASE" 2>&1 | grep -v '^bridge:' >"$D/loop.out"
if [ "$rc" -eq 0 ] && diff "$D/cross.out" "$D/loop.out" >/dev/null; then
  echo "SAME as the all-loopback replay.ts run (its bridge: lines left out)"
  exit 0
fi
echo "DIFFERENT from the all-loopback replay.ts run:"
diff "$D/cross.out" "$D/loop.out"
exit 1
