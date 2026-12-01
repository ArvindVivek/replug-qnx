#!/usr/bin/env bash
# Runs Replug on a QNX 8.0 guest and prints what happened, for evidence/.
#
# Where things run: this script, the charger simulator and the planner bridge
# run on the build machine (WSL2 or Linux); cp_hal, evccd and planner run on
# the guest, which reaches the build machine at REPLUG_HOST_IP. The planner
# bridge runs in replay mode: it makes NO model call (planner-bridge.ts).
#
#   scripts/qnx-run.sh push              copy build/qnx/* to the guest
#   scripts/qnx-run.sh probe             the day-1 probe (8 steps)
#   scripts/qnx-run.sh core              rp_tool on QNX against the host: rows and every corpus input
#   scripts/qnx-run.sh unit              the two C test programs, built for QNX, on the guest
#   scripts/qnx-run.sh case F01          one corpus case end to end, compared with the host twin
#   scripts/qnx-run.sh all               all 18 corpus cases, then a summary table
#   scripts/qnx-run.sh deadline [N]      the deadline demo N times (default 5): planner --delay-ms 10000
#   scripts/qnx-run.sh kill              kill -9 a waiting planner, then run F01 with a new one
#   scripts/qnx-run.sh start F01 [planner options]   start everything for a case and leave it running
#   scripts/qnx-run.sh stop              stop the three programs, the simulator and the bridge
#
# Needs: `make qnx` and `make build/evcc_demo build/rp_tool` done, the guest up
# (~/bin/qnx-guest.sh start replug-qnx 2305), Node 23.6 or newer on PATH.
# Environment: REPLUG_GUEST_SSH_PORT (2305), REPLUG_GUEST_KEY (~/.ssh/id_ed25519),
# REPLUG_HOST_IP (10.0.2.2, the host as a QEMU user-network guest sees it),
# REPLUG_SIM_PORT (15118), REPLUG_BRIDGE_PORT (15119).

set -u
cd "$(dirname "$0")/.." || exit 2
PORT="${REPLUG_GUEST_SSH_PORT:-2305}"
KEY="${REPLUG_GUEST_KEY:-$HOME/.ssh/id_ed25519}"
HOSTIP="${REPLUG_HOST_IP:-10.0.2.2}"
SIM_PORT="${REPLUG_SIM_PORT:-15118}"
BRIDGE_PORT="${REPLUG_BRIDGE_PORT:-15119}"
GDIR=/data/replug
RAW=evidence/raw
NODE="node --disable-warning=ExperimentalWarning"
DEADLINE_MS=8000
BRIDGE_MODE="${REPLUG_BRIDGE_MODE:-replay}" # replay, or live for the `live` command
SSH_OPTS=(-o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ConnectTimeout=10 -o BatchMode=yes -i "$KEY")
ALL_CASES="F01 F02 F03 F04 F05 F06 F07 F08 F09 F10 C01 C02 C03 C04 S01 S02 S03 S04"

g() { ssh "${SSH_OPTS[@]}" -p "$PORT" root@127.0.0.1 "$@"; }
# The guest enforces the security policy (docs/windows-runbook.md, step 4), so
# each program is started under its own type (target/qnx/replug.secpol).
# REPLUG_SECPOL=0 is for a guest image built without a policy.
ON_CPHAL=; ON_EVCCD=; ON_PLANNER=
if [ "${REPLUG_SECPOL:-1}" = 1 ]; then ON_CPHAL="on -T cphal_t "; ON_EVCCD="on -T evccd_t "; ON_PLANNER="on -T planner_t "; fi
die() { echo "qnx-run: $*" >&2; exit 2; }
mkdir -p "$RAW"

header() {
  echo "replug-qnx commit $(git rev-parse --short HEAD)$(git diff --quiet HEAD -- target host probes tests Makefile scripts 2>/dev/null || echo ' (with uncommitted changes)')"
  echo "date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "guest: $(g uname -a)"
  echo "guest cpu: $(g 'pidin info' | grep -c '^Processor') vCPUs, $(g 'pidin info' | sed -n 's/.*\(FreeMem:[^ ]*\).*/\1/p')"
  echo "virtual machine: $(qemu-system-x86_64 --version 2>/dev/null | head -1), KVM$([ -w /dev/kvm ] || echo ' NOT available'), inside $(uname -sr)"
  if grep -qi microsoft /proc/version 2>/dev/null; then
    echo "host: WSL2 on Windows (the guest is KVM nested under Hyper-V); $(nproc) host threads; load average $(cut -d' ' -f1-3 /proc/loadavg)"
  else
    echo "host: $(uname -srm); $(nproc) host threads; load average $(cut -d' ' -f1-3 /proc/loadavg)"
  fi
  echo "other QEMU guests running on this machine: $(( $(pgrep -c qemu-system 2>/dev/null || echo 1) - 1 ))"
  if [ "${REPLUG_SECPOL:-1}" = 1 ]; then
    echo "security policy: enforced on the guest (policy id $(g 'secpol -Q 2>&1' | tr '\n' ' ' | sed 's/ *$//')); cp_hal, evccd and planner run as cphal_t, evccd_t and planner_t"
  else
    echo "security policy: none (REPLUG_SECPOL=0)"
  fi
  if [ "$BRIDGE_MODE" = live ]; then
    echo "planner bridge: LIVE mode, every plan is a model call made during this run"
  elif [ -s evidence/qnx-live-plans.json ]; then
    echo "planner bridge: replay mode, no model call; for the cases in evidence/qnx-live-plans.json (the live pass on this guest) it sends the model's own saved plan after the saved latency, for the other cases the reference plan with the latency of evidence/killcheck-live.json"
  else
    echo "planner bridge: replay mode, no model call; reference plans with the latencies of evidence/killcheck-live.json"
  fi
  echo
}

# ---- slog2 helpers ----------------------------------------------------------

# slog2info lines look like:
#   Dec 01 02:55:14.804            replug_probe.827413                probe*     0  text
# Print "<ms of day> <buffer> <text>" for each line.
slog_parse() {
  awk '{
    if ($3 !~ /^[0-9][0-9]:[0-9][0-9]:[0-9][0-9]\.[0-9]+$/) next;
    split($3, t, /[:.]/); ms = ((t[1] * 60 + t[2]) * 60 + t[3]) * 1000 + t[4];
    buf = $5; sub(/\*$/, "", buf);
    line = $0; sub(/^[A-Za-z]+ +[0-9]+ +[0-9:.]+ +[^ ]+ +[^ ]+ +[0-9]+  ?/, "", line);
    print ms, buf, line;
  }'
}

# ms between the first line matching $2 and the first later line matching $3, in parsed slog file $1.
# The log of one run is short and does not cross midnight twice; one wrap is handled.
ms_between() {
  awk -v a="$2" -v b="$3" '
    { ms = $1; text = $0; sub(/^[0-9]+ [^ ]+ /, "", text) }
    !ta && text ~ a { ta = ms + 1; next }
    ta && !tb && text ~ b { tb = ms + 1 }
    END { if (ta && tb) { d = tb - ta; if (d < 0) d += 86400000; print d } else print "" }' "$1"
}

# ---- host side: simulator and bridge ---------------------------------------

host_stop() {
  if [ -f "$RAW/host.pids" ]; then
    while read -r p; do kill "$p" 2>/dev/null; done <"$RAW/host.pids"
    rm -f "$RAW/host.pids"
  fi
}

wait_port() {
  for _ in $(seq 1 50); do
    (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null && return 0
    sleep 0.1
  done
  return 1
}

host_start() { # case
  host_stop
  # shellcheck disable=SC2086
  $NODE host/sim/secc-server.ts --fault "$1" --port "$SIM_PORT" >"$RAW/sim.log" 2>&1 &
  echo $! >"$RAW/host.pids"
  # shellcheck disable=SC2086
  $NODE host/bridge/planner-bridge.ts --mode "$BRIDGE_MODE" --case "$1" --port "$BRIDGE_PORT" $([ "$BRIDGE_MODE" = live ] && echo "--save-plans evidence/qnx-live-plans.json") >"$RAW/bridge.log" 2>&1 &
  echo $! >>"$RAW/host.pids"
  wait_port "$SIM_PORT" || die "simulator did not start: $(cat "$RAW/sim.log")"
  wait_port "$BRIDGE_PORT" || die "bridge did not start: $(cat "$RAW/bridge.log")"
}

# ---- guest side -------------------------------------------------------------

guest_stop() {
  g "slay -f -Q planner evccd cp_hal 2>/dev/null; i=0; while [ \$i -lt 20 ] && { [ -e /dev/evcc ] || [ -e /dev/cp0 ]; }; do sleep 0.1; i=\$((i+1)); done; true" 2>/dev/null
}

guest_config() { # case
  local hf
  # shellcheck disable=SC2086
  hf=$($NODE host/demo/replay.ts --case "$1" --emit-history-file) || die "unknown case $1"
  g "mkdir -p $GDIR /var/evcc/chargers && rm -f /var/evcc/chargers/*" || die "guest not reachable"
  # shellcheck disable=SC2086
  $NODE host/demo/replay.ts --case "$1" --emit-config | g "cat > /var/evcc/evcc.conf"
  # shellcheck disable=SC2086
  $NODE host/demo/replay.ts --case "$1" --emit-history | g "cat > /var/evcc/chargers/$hf.seed; if [ -s /var/evcc/chargers/$hf.seed ]; then cp /var/evcc/chargers/$hf.seed /var/evcc/chargers/$hf; fi"
  echo "$hf"
}

start_cp_hal() { g "cd $GDIR && { ${ON_CPHAL}./cp_hal --sim-host $HOSTIP --sim-port $SIM_PORT >cp_hal.out 2>&1 & } ; waitfor /dev/cp0 5"; }
start_evccd() { g "cd $GDIR && { ${ON_EVCCD}./evccd -c /var/evcc/evcc.conf >evccd.out 2>&1 & } ; waitfor /dev/evcc 5"; }
start_planner() { # extra planner options
  g "cd $GDIR && { ${ON_PLANNER}./planner --host $HOSTIP --port $BRIDGE_PORT $* >planner.out 2>&1 & } ; sleep 1; true"
}

guest_start() { # extra planner options
  start_cp_hal || die "cp_hal did not attach /dev/cp0: $(g "cat $GDIR/cp_hal.out")"
  start_evccd || die "evccd did not attach /dev/evcc: $(g "cat $GDIR/evccd.out")"
  start_planner "$@"
}

# slogger2 keeps the buffers of processes that have exited, so every reader
# below looks only at the processes of the current run.
wait_result() { # seconds
  g "pid=\$(pidin -P evccd -F %a | tail -1 | tr -d ' '); i=0; while [ \$i -lt $1 ]; do slog2info -b evccd | grep \"evccd\\.\$pid \" | grep -q 'RESULT source' && exit 0; sleep 1; i=\$((i+1)); done; exit 1"
}

# The three buffers in time order, from the start of the cp_hal that is running now.
slog_capture() {
  g "slog2info -b cp_hal; slog2info -b evccd; slog2info -b planner" | sort -s -k1,3 |
    awk '{ line[NR] = $0; if ($5 ~ /^cp_hal/) { if ($4 != last) first = NR; last = $4 } }
         END { for (i = first; i >= 1 && i <= NR; i++) print line[i] }'
}

# The lines the host twin prints for a case, in a fixed order: evccd lines,
# history lines with the date removed, then RESULT.
canon_twin() { # file
  grep '^evccd: ' "$1"
  grep '^history: ' "$1" | sed -E 's/^history: [0-9-]+ /history: /'
  grep '^RESULT ' "$1"
}

# The same lines from a QNX run: parsed slog file, history file text, seed line count.
canon_qnx() { # parsed-slog history-file seed-lines
  awk '$2 == "evccd" { sub(/^[0-9]+ [^ ]+ /, ""); if ($0 !~ /^ready at / && $0 !~ /^RESULT /) print "evccd: " $0 }' "$1"
  tail -n +"$(( $3 + 1 ))" "$2" | sed -E 's/^[0-9-]+ /history: /'
  awk '$2 == "evccd" { sub(/^[0-9]+ [^ ]+ /, ""); if ($0 ~ /^RESULT /) print }' "$1"
}

# Runs one case. Leaves $RAW/<tag>.slog2.txt (raw), .parsed, .history, .twin, .qnx; sets CASE_* variables.
run_case() { # case tag twin-delay-ms [planner options]
  local c="$1" tag="$2" twin_delay="$3" hf seed
  shift 3
  host_start "$c"
  guest_stop
  hf=$(guest_config "$c")
  seed=$(g "wc -l < /var/evcc/chargers/$hf.seed" | tr -d ' ')
  guest_start "$@"
  g "echo plug > /dev/evcc" || die "plug failed"
  wait_result 60 || echo "qnx-run: no RESULT line within 60 s" >&2
  slog_capture >"$RAW/$tag.slog2.txt"
  slog_parse <"$RAW/$tag.slog2.txt" >"$RAW/$tag.parsed"
  g "cat /var/evcc/chargers/$hf 2>/dev/null" >"$RAW/$tag.history"
  sleep 0.3
  cp "$RAW/bridge.log" "$RAW/$tag.bridge.log"
  # The host twin for the same case, bridge in the same mode. Its output does not
  # depend on the guest, so it is kept between runs.
  local twin="$RAW/twin-$c-$twin_delay.out"
  if [ ! -s "$twin" ]; then
    # shellcheck disable=SC2086
    $NODE host/demo/replay.ts --case "$c" --bridge-mode replay $([ "$twin_delay" -gt 0 ] && echo "--delay-ms $twin_delay") >"$twin" 2>&1
  fi
  canon_twin "$twin" >"$RAW/$tag.twin"
  canon_qnx "$RAW/$tag.parsed" "$RAW/$tag.history" "${seed:-0}" >"$RAW/$tag.qnx"
  CASE_SAME=no
  diff "$RAW/$tag.qnx" "$RAW/$tag.twin" >"$RAW/$tag.diff" && CASE_SAME=yes
  CASE_RESULT=$(grep '^RESULT ' "$RAW/$tag.qnx" | head -1)
  CASE_AI_MS=$(ms_between "$RAW/$tag.parsed" '^job [0-9]+ ready' '^decision [0-9]+:')
  CASE_DWELL_MS=$(ms_between "$RAW/$tag.parsed" '^attempt 1 failed' '^attempt 2:')
  CASE_LATE_MS=$(ms_between "$RAW/$tag.parsed" '^job [0-9]+ ready' '^AI late, using table')
}

show_case() { # tag
  echo "--- slog2info on the guest (buffers cp_hal, evccd, planner; time order)"
  cat "$RAW/$1.slog2.txt"
  echo "--- charger history file on the guest"
  cat "$RAW/$1.history"
  echo "--- planner bridge log on the host"
  cat "$RAW/$1.bridge.log"
  echo "--- compared with the host twin (evccd lines, history lines without the date, RESULT)"
  if [ "$CASE_SAME" = yes ]; then
    echo "SAME: $(wc -l <"$RAW/$1.qnx" | tr -d ' ') lines match the host twin (node host/demo/replay.ts, bridge in replay mode)"
  else
    echo "DIFFERENT from the host twin (< QNX, > twin):"
    cat "$RAW/$1.diff"
  fi
  echo "--- times read from the slog2 timestamps (1 ms resolution)"
  [ -n "$CASE_AI_MS" ] && echo "job ready to decision: $CASE_AI_MS ms"
  [ -n "$CASE_LATE_MS" ] && echo "job ready to 'AI late, using table': $CASE_LATE_MS ms (deadline $DEADLINE_MS ms, error $(( CASE_LATE_MS - DEADLINE_MS )) ms)"
  [ -n "$CASE_DWELL_MS" ] && echo "attempt 1 failed to attempt 2 start: $CASE_DWELL_MS ms"
  echo "$CASE_RESULT"
}

# ---- commands ---------------------------------------------------------------

cmd="${1:-}"
[ -n "$cmd" ] || die "usage: see the header of $0"
shift
case "$cmd" in
push)
  for f in rp_tool replug_probe evccd planner cp_hal test_core test_evcc; do
    [ -x "build/qnx/$f" ] || die "build/qnx/$f is missing: run 'make qnx' with the SDP environment loaded"
  done
  guest_stop
  g "mkdir -p $GDIR" || die "guest not reachable on port $PORT"
  scp "${SSH_OPTS[@]}" -q -P "$PORT" build/qnx/rp_tool build/qnx/replug_probe build/qnx/evccd build/qnx/planner \
    build/qnx/cp_hal build/qnx/test_core build/qnx/test_evcc "root@127.0.0.1:$GDIR/" || die "scp failed"
  g "ls -l $GDIR"
  ;;
probe)
  header
  echo "\$ $GDIR/replug_probe"
  g "$GDIR/replug_probe; echo \"exit code: \$?\""
  ;;
probe-slog2)
  g "slog2info -b replug_probe"
  ;;
core)
  header
  D=$(mktemp -d)
  trap 'rm -rf "$D"' EXIT
  fail=0
  build/rp_tool rows >"$D/host-rows.txt"
  g "$GDIR/rp_tool rows" >"$D/qnx-rows.txt"
  if cmp -s "$D/host-rows.txt" "$D/qnx-rows.txt"; then
    echo "rp_tool rows: QNX output is the same $(wc -l <"$D/qnx-rows.txt" | tr -d ' ') lines, byte for byte, as the host ($(uname -sm), $(cc --version | head -1))"
  else
    echo "rp_tool rows: DIFFERENT"; diff "$D/qnx-rows.txt" "$D/host-rows.txt"; fail=1
  fi
  # shellcheck disable=SC2086
  $NODE host/score/rp-inputs.ts "$D/in" || die "rp-inputs failed"
  # One script, run on both sides: every command on every input.
  cat >"$D/run.sh" <<'EOF'
RP="$1"; IN="$2"
for f in "$IN"/*.ctx; do
  id=${f##*/}; id=${id%.ctx}
  for v in appendix best; do
    echo "== $id table --variant $v"; "$RP" table --variant $v <"$f"; echo "exit $?"
    echo "== $id decide --variant $v --ai none"; "$RP" decide --variant $v --ai none <"$f"; echo "exit $?"
  done
  if [ -f "$IN/$id.plan" ]; then
    echo "== $id check"; "$RP" check <"$IN/$id.plan"; echo "exit $?"
    for ai in on_time late invalid; do
      echo "== $id decide --variant best --ai $ai"; "$RP" decide --variant best --ai $ai <"$IN/$id.plan"; echo "exit $?"
    done
  fi
done
EOF
  sh "$D/run.sh" build/rp_tool "$D/in" >"$D/host-out.txt" 2>&1
  g "rm -rf $GDIR/in && mkdir -p $GDIR/in"
  scp "${SSH_OPTS[@]}" -q -P "$PORT" "$D"/in/* "root@127.0.0.1:$GDIR/in/" || die "scp failed"
  scp "${SSH_OPTS[@]}" -q -P "$PORT" "$D/run.sh" "root@127.0.0.1:$GDIR/in-run.sh" || die "scp failed"
  g "sh $GDIR/in-run.sh $GDIR/rp_tool $GDIR/in" >"$D/qnx-out.txt" 2>&1
  n=$(grep -c '^== ' "$D/host-out.txt")
  if cmp -s "$D/host-out.txt" "$D/qnx-out.txt"; then
    echo "rp_tool table, check and decide: $n commands over the $(ls "$D"/in/*.ctx | wc -l | tr -d ' ') corpus contexts and $(ls "$D"/in/*.plan | wc -l | tr -d ' ') plans give the same output on QNX and on the host, byte for byte ($(wc -l <"$D/qnx-out.txt" | tr -d ' ') lines, sha256 $(sha256sum "$D/host-out.txt" | cut -c1-16) on the host copy of both)"
  else
    echo "rp_tool table, check and decide: DIFFERENT"; diff "$D/qnx-out.txt" "$D/host-out.txt" | head -40; fail=1
  fi
  exit $fail
  ;;
rows)
  g "$GDIR/rp_tool rows"
  ;;
unit)
  header
  echo "\$ $GDIR/test_core"
  g "cd $GDIR && ./test_core; echo \"exit code: \$?\"" 2>&1 | tail -5
  echo "\$ $GDIR/test_evcc"
  g "cd $GDIR && ./test_evcc; echo \"exit code: \$?\"" 2>&1 | tail -5
  ;;
case)
  c="${1:-F01}"
  header
  echo "case $c: $($NODE -e "import('./host/score/corpus.ts').then(m=>console.log(m.CASES.find(x=>x.id==='$c')?.title ?? 'unknown'))")"
  run_case "$c" "case-$c" 0
  show_case "case-$c"
  guest_stop; host_stop
  [ "$CASE_SAME" = yes ]
  ;;
live)
  # One live pass of the 10 faults: the bridge calls the model (it needs
  # ANTHROPIC_API_KEY in its environment and costs money) and saves each plan
  # in evidence/qnx-live-plans.json, which replay mode uses from then on.
  [ -n "${ANTHROPIC_API_KEY:-}" ] || die "live needs ANTHROPIC_API_KEY in the environment"
  BRIDGE_MODE=live
  ALL_CASES="${*:-F01 F02 F03 F04 F05 F06 F07 F08 F09 F10}"
  for c in $ALL_CASES; do rm -f "$RAW/twin-$c-"*.out; done
  ;&
all)
  header
  printf '%-5s %-8s %-6s %-3s %-8s %-10s %-9s %-9s %s\n' case kind source ok attempts same-twin ai-ms dwell-ms title
  nsame=0; nfault_ok=0; ncases=0
  for c in $ALL_CASES; do
    run_case "$c" "all-$c" 0
    ncases=$((ncases + 1))
    kind=$($NODE -e "import('./host/score/corpus.ts').then(m=>{const c=m.CASES.find(x=>x.id==='$c');console.log(c.kind+'|'+c.title)})")
    src=$(echo "$CASE_RESULT" | sed -n 's/.*source=\([A-Z]*\).*/\1/p')
    ok=$(echo "$CASE_RESULT" | sed -n 's/.* ok=\([01]\).*/\1/p')
    att=$(echo "$CASE_RESULT" | sed -n 's/.*attempts=\([0-9]*\).*/\1/p')
    [ "$CASE_SAME" = yes ] && nsame=$((nsame + 1))
    [ "${kind%%|*}" = fault ] && [ "$ok" = 1 ] && nfault_ok=$((nfault_ok + 1))
    printf '%-5s %-8s %-6s %-3s %-8s %-10s %-9s %-9s %s\n' "$c" "${kind%%|*}" "${src:--}" "${ok:--}" "${att:--}" "$CASE_SAME" "${CASE_AI_MS:--}" "${CASE_DWELL_MS:--}" "${kind#*|}"
  done
  guest_stop; host_stop
  echo
  echo "cases run end to end on the guest: $ncases"
  echo "cases whose evccd, history and RESULT lines match the host twin: $nsame of $ncases"
  echo "fault cases (F01 to F10) that end charging (ok=1) on the guest: $nfault_ok of 10"
  if [ "$BRIDGE_MODE" = live ]; then
    echo "--- planner bridge log lines of this run (model, latency measured by the bridge)"
    for c in $ALL_CASES; do sed -n "s/^bridge: /$c /p" "$RAW/all-$c.bridge.log"; done
  fi
  echo "ai-ms: 'job ready' to 'decision' on the guest (slog2 timestamps). It is the latency the bridge"
  echo "sends (live: the model's own answer time; replay: the recorded one) plus the relay; for S03 the injected plan is sent at"
  echo "once, and for S04 it is the deadline, because the injected plan is late."
  echo "dwell-ms: 'attempt 1 failed' to the start of attempt 2."
  [ "$nsame" = "$ncases" ]
  ;;
deadline)
  n="${1:-5}"
  header
  echo "deadline demo: case F01, planner --delay-ms 10000 (longer than the largest deadline evccd accepts, 9000 ms), deadline $DEADLINE_MS ms, $n runs"
  echo
  errs=""
  for i in $(seq 1 "$n"); do
    run_case F01 "deadline-$i" 10000 --delay-ms 10000
    # The planner posts its plan about 10 s after the job; wait for the refusal line.
    g "pid=\$(pidin -P planner -F %a | tail -1 | tr -d ' '); i=0; while [ \$i -lt 15 ]; do slog2info -b planner | grep \"planner\\.\$pid \" | grep -q 'late: evccd used the table' && exit 0; sleep 1; i=\$((i+1)); done; exit 1"
    slog_capture >"$RAW/deadline-$i.slog2.txt"
    late=$(grep -c 'late: evccd used the table' "$RAW/deadline-$i.slog2.txt")
    err=$(( ${CASE_LATE_MS:-0} - DEADLINE_MS ))
    errs="$errs $err"
    echo "run $i: 'job ready' to 'AI late, using table' ${CASE_LATE_MS:-?} ms, error $err ms; late post refused: $([ "$late" -ge 1 ] && echo yes || echo NO); same lines as the host twin: $CASE_SAME; $CASE_RESULT"
    [ "$i" = 1 ] && cp "$RAW/deadline-1.slog2.txt" "$RAW/deadline-first.slog2.txt"
  done
  guest_stop; host_stop
  echo
  echo "deadline error over $n runs (ms, from slog2 timestamps with 1 ms resolution):$errs"
  echo "$errs" | tr ' ' '\n' | grep -v '^$' | sort -n | awk '{a[NR]=$1} END {print "min " a[1] " ms, max " a[NR] " ms"}'
  echo
  echo "--- slog2info of run 1 (buffers cp_hal, evccd, planner; time order)"
  cat "$RAW/deadline-first.slog2.txt"
  ;;
secpol)
  header
  host_start F01
  guest_stop
  guest_config F01 >/dev/null
  guest_start
  q() { echo "qnx# $1"; g "$1; echo \"exit code: \$?\"" 2>&1; }
  echo "--- the policy in force, and what it lets each Replug type connect to"
  q "ls -l /proc/boot/secpol.bin"
  q "secpol -Q"
  for t in planner_t evccd_t cphal_t; do q "secpol -f connect -t $t"; done
  echo "--- the three programs running under their types"
  q "pidin -F '%a %b %N %p %J %B' | grep -E 'pid|cp_hal|evccd|planner'"
  echo "--- 1. planner_t may open /dev/evcc but not /dev/cp0 (the root login, user_root_t, may open both)"
  q "on -T planner_t cat /dev/evcc"
  q "on -T planner_t cat /dev/cp0"
  q "cat /dev/cp0"
  echo "--- 2. a type the root login has no right to switch to"
  q "on -T slogger_t true"
  guest_stop
  echo "--- 3. only cphal_t may attach /dev/cp0: cp_hal started as evccd_t, then as planner_t"
  q "cd $GDIR && on -T evccd_t ./cp_hal --sim-host $HOSTIP --sim-port $SIM_PORT"
  q "cd $GDIR && on -T planner_t ./cp_hal --sim-host $HOSTIP --sim-port $SIM_PORT"
  q "ls /dev/cp0"
  echo "--- 4. evccd_t may connect to cp_hal and the logger only: a planner started as evccd_t cannot open /dev/evcc"
  start_cp_hal; start_evccd
  q "cd $GDIR && on -T evccd_t ./planner --host $HOSTIP --port $BRIDGE_PORT"
  echo "--- 5. the same programs under their own types still work: F01 end to end"
  guest_stop; host_stop
  run_case F01 secpol-F01 0
  echo "$CASE_RESULT; same lines as the host twin: $CASE_SAME"
  guest_stop; host_stop
  [ "$CASE_SAME" = yes ]
  ;;
kill)
  header
  echo "kill check: a planner blocked in DCMD_EVCC_GET_JOB is killed with SIGKILL; evccd must release it and serve a new one"
  host_start F01
  guest_stop
  guest_config F01 >/dev/null
  guest_start
  echo "--- before: pidin of the planner (it is REPLY-blocked on evccd)"
  g "pidin -P planner -F '%a %N %p %J %B'"
  g "slay -f -Q -s SIGKILL planner; sleep 1"
  echo "--- after kill -9: pidin of the planner (no row means it is gone)"
  g "pidin -P planner -F '%a %N %p %J %B' 2>&1"
  echo "--- log so far"
  slog_capture
  echo "--- a new planner, then plug in"
  start_planner
  g "echo plug > /dev/evcc"
  wait_result 60 || echo "no RESULT line within 60 s"
  echo "--- log of the whole run"
  slog_capture
  guest_stop; host_stop
  ;;
start)
  c="${1:-F01}"
  [ $# -gt 0 ] && shift
  host_start "$c"
  guest_stop
  guest_config "$c" >/dev/null
  guest_start "$@"
  ;;
host-start) # used by scripts/qnx-demo.sh
  host_start "${1:-F01}"
  ;;
guest-config) # used by scripts/qnx-demo.sh: stop the programs, write the config and history of a case
  guest_stop
  guest_config "${1:-F01}"
  ;;
stop)
  guest_stop
  host_stop
  ;;
*)
  die "unknown command: $cmd"
  ;;
esac
