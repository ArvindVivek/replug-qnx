#!/usr/bin/env bash
# Writes every QNX evidence file in evidence/ from fresh runs on the guest.
# Takes about 12 minutes. Makes no model call.
#
#   scripts/qnx-evidence.sh [deadline-runs]      (default 10)
#
# Before: `make qnx` (SDP environment loaded), `make build/rp_tool
# build/evcc_demo`, guest up, then `scripts/qnx-run.sh push`.
# Every file starts with a header that names the commit, the guest, the QEMU
# version, the host load and how many other guests were running, so a run on
# a quiet machine can be told from a development run.

set -u
cd "$(dirname "$0")/.." || exit 2
N="${1:-10}"
E=evidence
R=scripts/qnx-run.sh
rc=0
step() { # file command...
  local f="$1"
  shift
  if "$@" >"$E/$f" 2>&1; then echo "ok    $f"; else echo "FAIL  $f (exit $?)"; rc=1; fi
}
step probe-output.txt $R probe
# The probe's own slog2 lines (the buffers of earlier probe runs are left out).
$R probe-slog2 | awk '{ line[NR] = $0; id[NR] = $4; last = $4 } END { for (i = 1; i <= NR; i++) if (id[i] == last) print line[i] }' >"$E/probe-slog2.txt"
echo "ok    probe-slog2.txt"
$R rows >"$E/qnx-rows.txt"
build/rp_tool rows >"$E/host-rows.txt"
if cmp -s "$E/qnx-rows.txt" "$E/host-rows.txt"; then echo "ok    qnx-rows.txt is the same as host-rows.txt"; else echo "FAIL  qnx-rows.txt differs from host-rows.txt"; rc=1; fi
step qnx-core.txt $R core
step qnx-unit-tests.txt $R unit
grep -q '^183/183 checks passed' "$E/qnx-unit-tests.txt" && grep -q '^289/289 checks passed' "$E/qnx-unit-tests.txt" || { echo "FAIL  qnx-unit-tests.txt: counts are not 183/183 and 289/289"; rc=1; }
step demo-slog2.txt $R case F01
step qnx-killed-planner.txt $R kill
step qnx-secpol.txt $R secpol
step qnx-cases.txt $R all
step deadline-slog2.txt $R deadline "$N"
exit $rc
