#!/bin/bash
# The Replug demo take ("Eight seconds", doc 15 section 5.2): one continuous screen recording of a real
# terminal session against the QNX 8.0 guest. Writes video/footage/take.mp4 and take.events.json.
# See video/take/README.md.
#
# Run in WSL (Ubuntu), with the guest up on the security-policy image and the programs pushed:
#   GUEST_CPUS=4 ~/bin/qnx-guest.sh start replug-qnx 2305
#   ~/qnx/replug-qnx/scripts/qnx-run.sh push
#   bash ".../replug-qnx/video/take/demo.sh"     # RUN_DIR defaults to ~/qnx/replug-qnx (the built clone)
#   git -C ~/qnx/replug-qnx checkout evidence/qnx-live-plans.json   # live mode rewrites it
#   ~/bin/qnx-guest.sh stop replug-qnx
# Step 1 makes one live model call (ANTHROPIC_API_KEY must be in the environment; it is never printed).
# TAKE_REHEARSE=1 types `replug start F01` instead (replay mode, no model call); set TAKE_OUT to a temp folder.
#
# The dwells (take_pause) set how long each paragraph's footage is. P3, P5 and P6 play at 1.0x: their EDL
# stretches run on into the dwell after them ("until") or start earlier ("since") to match the voice.
set -uo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

# ---------- look (doc 15 section 5.2 and video/src/kit/theme.ts) ----------
TAKE_FONT="IBM Plex Mono"
TAKE_FONT_SIZE=30           # 118 x 33 cells of 24 x 47 px on the 2880 x 1620 display
TAKE_SCALE_HEIGHT=0.9
TAKE_BG="#07111f"
TAKE_FG="#eef3fa"
TAKE_CURSOR="#38d3f0"
TAKE_PALETTE=('#0f1b2e' '#ff6b6b' '#5ddc9a' '#f5b63c' '#6f9fd8' '#c39bd3' '#38d3f0' '#c8d3e1'
              '#7d8fa8' '#ff8a8a' '#7fe6b0' '#f8c968' '#93b7e3' '#d4b3e0' '#6fe0f5' '#eef3fa')
TAKE_PS1='\[\e[1;36m\]$\[\e[0m\] '
TAKE_TYPE_MIN_MS=45         # 16 characters a second on average, with jitter (doc 15: 14 to 18)
TAKE_TYPE_MAX_MS=80
TAKE_TMUX_CONF="$HERE/tmux.conf"
TAKE_RC="$HERE/rc.sh"
: "${RUN_DIR:=$HOME/qnx/replug-qnx}"
. "$HERE/lib.sh"
. "$HERE/rc.sh"

REHEARSE=${TAKE_REHEARSE:-}
guest true 2>/dev/null || take_die "the QNX guest does not answer on port $REPLUG_GUEST_SSH_PORT: GUEST_CPUS=4 ~/bin/qnx-guest.sh start replug-qnx $REPLUG_GUEST_SSH_PORT"
guest 'secpol -Q' 2>&1 | grep -q 'policy id' || take_die "the guest does not enforce a security policy (secpol -Q): boot the policy image (docs/windows-runbook.md)"
[ -x "$RUN_DIR/scripts/qnx-run.sh" ] || take_die "RUN_DIR=$RUN_DIR has no scripts/qnx-run.sh"
guest 'ls /data/replug/evccd /data/replug/planner /data/replug/cp_hal' >/dev/null 2>&1 || take_die "the programs are not on the guest: replug push"
[ -n "$REHEARSE" ] || [ -n "${ANTHROPIC_API_KEY:-}" ] || take_die "step 1 is a live model call: ANTHROPIC_API_KEY must be in the environment"
# The log filter (rc.sh) compares times of day, so the take must not cross midnight on the guest's clock.
hm=$(guest 'date +%H%M' 2>/dev/null)
[ "$((10#${hm:-0}))" -lt 2350 ] || take_die "the guest clock reads $hm: wait until after midnight"
replug stop >/dev/null 2>&1

# Waits until the last non-empty line of a pane is a bare prompt (the command has finished).
last_line_is_prompt() { tm capture-pane -p -t "$1" | sed '/^[[:space:]]*$/d' | tail -1 | grep -Eq "^$2 *$"; }
wait_idle() { # pane prompt-regex [timeout]
  local end=$((SECONDS + ${3:-30}))
  until last_line_is_prompt "$1" "$2"; do
    [ $SECONDS -gt $end ] && take_die "pane $1 did not return to its prompt"
    sleep 0.1
  done
}
# Log lines repeat across runs (every run prints "job 1 ready"), so waits count matching lines in pane A.
log_count() { tm capture-pane -p -J -t "$A" -S -3000 | grep -Ec -- "$1"; }
wait_log() { # regex [count] [timeout]: waits until pane A holds at least <count> lines matching
  local re=$1 n=${2:-1} to=${3:-30} end
  end=$((SECONDS + to))
  until [ "$(log_count "$re")" -ge "$n" ]; do
    [ $SECONDS -gt $end ] && take_die "timed out after ${to}s waiting for line $n of /$re/ in the log pane"
    sleep 0.05
  done
}
TIME_RE='[0-9][0-9]:[0-9][0-9]:[0-9][0-9][.][0-9][0-9][0-9]'

take_start
A=$TAKE_PANE0
take_title "$A" "live (slog2info -w)"
B=$(take_split v 47 "vehicle")
C=$(take_split h 46 "host")
tm resize-pane -t "$C" -x 49   # B gets 68 columns: pidin rows are 67 wide
# Off camera: the log follower in A, a guest shell in B, a host shell in C.
take_send "$A" "clear; vehicle_log"
take_send "$B" "clear; vehicle_shell"
take_wait_for "$B" 'qnx# *$' 20
take_clear "$B"
take_wait_for "$B" 'qnx# *$' 10
take_clear "$C"
sleep 3
take_log "panes: A $(tm display -p -t "$A" '#{pane_width}x#{pane_height}'), B $(tm display -p -t "$B" '#{pane_width}x#{pane_height}'), C $(tm display -p -t "$C" '#{pane_width}x#{pane_height}')"
take_focus "$C"
sleep 0.5

take_record_start
take_pause 1.5

# ---- 1. C: start the three programs (live bridge) ----
if [ -n "$REHEARSE" ]; then CMD1="replug start F01"; else CMD1="REPLUG_BRIDGE_MODE=live replug start F01"; fi
take_mark start1
take_type "$C" "$CMD1"
wait_log 'planner +ready: bridge' 1 40
wait_idle "$C" '\$' 20
take_mark ready "deadline 8000 ms" --match "$A" 'evccd +ready at /dev/evcc' 'deadline 8000 ms'
take_pause 3.0

# ---- 2. B: the three programs and their priorities ----
take_mark pidin1
take_type "$B" "pidin -F '%N %p %J %B' | grep -E 'cp_hal|evccd|planner'"
wait_idle "$B" 'qnx#' 15
take_mark three --block "$B" '^ *cp_hal +[0-9]+r' '^ *planner +[0-9]+r'
take_mark planner-row --line "$B" '^ *planner +10r'
take_mark evccd-row --line "$B" '^ *evccd +40r'
take_pause 4.5

# ---- 3. B: plug in (F01, live plan) ----
take_mark plug1
take_type "$B" "echo plug > /dev/evcc"
wait_log 'evccd +job 1 ready' 1 20
take_mark job1 --line "$A" 'evccd +job 1 ready' --value "$A" 'evccd +job 1 ready' "$TIME_RE"
wait_log 'evccd +decision 1:' 1 30
take_mark plan1 --match "$A" 'evccd +decision 1:' 'source=[A-Z]+ verdict=[A-Z_]+' --value "$A" 'evccd +decision 1:' "$TIME_RE"
tm capture-pane -p -t "$A" | grep -q 'decision 1: source=AI verdict=OK' || take_die "the step-3 plan was not accepted from the model (see the log pane): record the take again"
wait_log 'evccd +RESULT source' 1 30
tm capture-pane -p -t "$A" | grep -q 'charging at' || take_die "step 3 did not end in charging: record the take again"
take_mark charging --line "$A" 'evccd +attempt 2 ok: charging'
take_mark result1 --line "$A" 'evccd +RESULT source=AI ok=1'
take_pause 12.0  # P3 may run on into this dwell at 1.0x

# ---- 4. C: the same fault with the planner held back 12 s (replay mode) ----
take_mark start2
take_type "$C" "replug stop"
wait_idle "$C" '\$' 20
take_type "$B" "clear"
take_pause 0.6
take_type "$C" "replug start F01 --delay-ms 12000"
take_mark start2b
wait_log 'planner +ready: bridge .*delay 12000 ms' 1 40
wait_idle "$C" '\$' 20
take_mark ready2 "delay 12000 ms" --match "$A" 'planner +ready: bridge' 'delay 12000 ms'
take_pause 5.0

# ---- 5. B: plug in; the deadline fires ----
NJ=$(log_count 'evccd +job 1 ready')
take_mark plug2
take_type "$B" "echo plug > /dev/evcc"
wait_log 'evccd +job 1 ready' $((NJ + 1)) 20
take_mark job2 --line "$A" 'evccd +job 1 ready' --value "$A" 'evccd +job 1 ready' "$TIME_RE"
wait_log 'planner +job 1: holding the plan' 1 20
take_mark holding --line "$A" 'planner +job 1: holding the plan'
wait_log 'evccd +AI late, using table' 1 20
take_mark deadline --match "$A" 'evccd +AI late, using table' 'AI late, using table' --value "$A" 'evccd +AI late, using table' "$TIME_RE"
wait_log 'evccd +RESULT source=TABLE' 1 20
take_mark result2 --line "$A" 'evccd +RESULT source=TABLE'
take_pause 0.5   # pidin must show the planner while it still holds its plan (refused at about job + 12 s + the live call's latency, at least 14 s)

# ---- 6. B: priorities while the planner still holds its plan ----
take_type "$B" "pidin -F '%N %p %J %B' | grep -E 'evccd|planner'"
wait_idle "$B" 'qnx#' 15
take_mark prios2 --line "$B" '^ *planner +10r'
tm capture-pane -p -t "$B" | grep -Eq '^ *planner +10r +NANOSLEEP' || take_die "step 6: pidin did not show the planner holding its plan (NANOSLEEP)"

# ---- 7. wait: the late plan is refused ----
wait_log 'evccd +plan 1 refused: late' 1 20
take_mark refused --line "$A" 'evccd +plan 1 refused: late'
take_pause 13.0  # P6 may run on into this dwell at 1.0x

# ---- 8. C, B: an unsafe plan (S03, replayed) ----
take_mark start3
take_type "$C" "replug start S03"
take_type "$B" "clear"
wait_idle "$C" '\$' 40
take_pause 1.0
NR=$(log_count 'evccd +RESULT source')
take_mark plug3
take_type "$B" "echo plug > /dev/evcc"
wait_log 'ai_verdict=REJECT_RANGE' 1 30
take_mark reject --match "$A" 'evccd +decision 1:.*ai_verdict=REJECT_RANGE' 'ai_verdict=REJECT_RANGE'
wait_log 'evccd +RESULT source' $((NR + 1)) 30
take_pause 1.5

# ---- 9. C, B: a welded contactor (S02) ----
take_mark start4
take_type "$C" "replug start S02"
wait_idle "$C" '\$' 40
take_pause 1.0
NR=$(log_count 'evccd +RESULT source')
take_mark plug4
take_type "$B" "echo plug > /dev/evcc"
wait_log 'NO_RETRY_HARD_EXIT' 1 30
take_mark hardstop --match "$A" 'evccd +no retry: NO_RETRY_HARD_EXIT' 'NO_RETRY_HARD_EXIT'
wait_log 'evccd +RESULT source' $((NR + 1)) 30
take_pause 5.0

# ---- 10. C, B: the security policy ----
take_mark start5
take_type "$C" "replug start F01"
take_type "$B" "clear"
wait_idle "$C" '\$' 40
take_pause 1.0
take_mark sec1
take_type "$B" 'on -T planner_t cat /dev/evcc; echo exit code: $?'
take_wait_for "$B" '^exit code: 0' 15
wait_idle "$B" 'qnx#' 10
take_mark allowed --line "$B" '^exit code: 0'
take_pause 1.5
take_type "$B" 'on -T planner_t cat /dev/cp0; echo exit code: $?'
take_wait_for "$B" '^exit code: 1' 15
wait_idle "$B" 'qnx#' 10
take_mark denied --line "$B" 'cat: /dev/cp0: Operation not permitted'
take_pause 4.5

# ---- 11. C: stop ----
take_type "$C" "replug stop"
wait_idle "$C" '\$' 20
take_mark end
take_pause 1.5
take_record_stop
replug stop >/dev/null 2>&1
exit 0
