#!/usr/bin/env bash
# The demo flows for the video, on the QNX 8.0 guest. Each one prints the
# commands it runs on the guest and their real output; nothing is canned.
# Record one with asciinema (see docs/windows-runbook.md, "Clips"):
#
#   asciinema rec -c "scripts/qnx-demo.sh f01" video/clips/02-f01-retry.cast
#
#   scripts/qnx-demo.sh start      the three programs start; devices, priorities, startup log
#   scripts/qnx-demo.sh f01        fault F01 end to end: failure, AI plan in time, retry, charging
#   scripts/qnx-demo.sh deadline   the same fault with a planner 10 s slow: 'AI late, using table'
#   scripts/qnx-demo.sh safety     S03 (an unsafe plan is thrown away) and S02 (hard stop, AI never asked)
#   scripts/qnx-demo.sh kill       kill -9 a waiting planner; evccd releases it and serves a new one
#   scripts/qnx-demo.sh probe      the day-1 probe, then the C unit tests, on the guest
#   scripts/qnx-demo.sh secpol     the security policy: what planner_t may and may not open
#
# Lines starting with "qnx#" are commands run on the guest over ssh, shown
# without their output redirection (">file 2>&1"). The log is followed live
# with `slog2info -w`. The charger simulator and the planner bridge run on the
# host; the bridge is in replay mode and makes no model call.
# REPLUG_DEMO_PACE=0 removes the reading pauses (for transcripts).

set -u
cd "$(dirname "$0")/.." || exit 2
PORT="${REPLUG_GUEST_SSH_PORT:-2305}"
KEY="${REPLUG_GUEST_KEY:-$HOME/.ssh/id_ed25519}"
HOSTIP="${REPLUG_HOST_IP:-10.0.2.2}"
GDIR=/data/replug
PACE="${REPLUG_DEMO_PACE:-1}"
SSH_OPTS=(-o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ConnectTimeout=10 -o BatchMode=yes -i "$KEY")
g() { ssh "${SSH_OPTS[@]}" -p "$PORT" root@127.0.0.1 "$@"; }
R=scripts/qnx-run.sh
# REPLUG_SECPOL=1: start each program under its security policy type.
ON_CPHAL=; ON_EVCCD=; ON_PLANNER=
if [ "${REPLUG_SECPOL:-1}" = 1 ]; then ON_CPHAL="on -T cphal_t "; ON_EVCCD="on -T evccd_t "; ON_PLANNER="on -T planner_t "; fi

pause() { [ "$PACE" = 0 ] || sleep "$1"; }
note() { printf '\n\033[1;36m# %s\033[0m\n' "$*"; pause 1.5; }
# show <displayed command> [real command]: print the command, run it on the guest.
show() {
  printf '\033[1;32mqnx#\033[0m %s\n' "$1"
  pause 0.6
  g "${2:-$1}"
}

# The slog2 ids ("evccd.1234") of the three programs running now.
ids() { g "pidin -F '%N.%a' -P cp_hal; pidin -F '%N.%a' -P evccd; pidin -F '%N.%a' -P planner" | tr -d ' ' | grep -v '^name' | tr '\n' ' '; }

# Follow the three slog2 buffers live, printing only lines of the current
# processes that are newer than the lines already shown, until a line matches
# the stop pattern (or nothing arrives for 40 s).
follow() { # stop-regex
  local want line id seen="$SEEN"
  want=" $(ids)"
  printf '\033[1;32mqnx#\033[0m slog2info -w -b cp_hal -b evccd -b planner\n'
  coproc FOLLOW { exec ssh "${SSH_OPTS[@]}" -p "$PORT" root@127.0.0.1 "slog2info -w -b cp_hal -b evccd -b planner"; }
  local pid=$FOLLOW_PID
  while IFS= read -r -t 40 line <&"${FOLLOW[0]}"; do
    id=$(echo "$line" | awk '{print $4}')
    case "$want" in *" $id "*) ;; *) continue ;; esac
    case "$line" in *-----ONLINE-----*) continue ;; esac
    case "$seen" in *"|$line|"*) continue ;; esac
    echo "$line"
    SEEN="$SEEN|$line|"
    if echo "$line" | grep -Eq "$1"; then break; fi
  done
  kill "$pid" 2>/dev/null
  wait "$pid" 2>/dev/null
  g "slay -f -Q slog2info 2>/dev/null; true"
  pause 1
}
SEEN="|"

start_three() { # case [planner options]
  local c="$1"
  shift
  $R host-start "$c" || exit 2
  $R guest-config "$c" >/dev/null || exit 2
  show "${ON_CPHAL}./cp_hal --sim-host $HOSTIP &" "cd $GDIR && { ${ON_CPHAL}./cp_hal --sim-host $HOSTIP >cp_hal.out 2>&1 & } ; waitfor /dev/cp0 5"
  show "${ON_EVCCD}./evccd -c /var/evcc/evcc.conf &" "cd $GDIR && { ${ON_EVCCD}./evccd -c /var/evcc/evcc.conf >evccd.out 2>&1 & } ; waitfor /dev/evcc 5"
  show "${ON_PLANNER}./planner --host $HOSTIP $* &" "cd $GDIR && { ${ON_PLANNER}./planner --host $HOSTIP $* >planner.out 2>&1 & } ; sleep 1; true"
}

finish() { $R stop; }

flow="${1:-}"
case "$flow" in
start)
  note "Replug on QNX 8.0 (x86_64 guest, QEMU/KVM under WSL2 on Windows 11)"
  show "uname -a"
  note "Start the charge-port layer, the retry daemon and the AI planner relay"
  start_three F01
  note "Two resource managers; the planner is only a client"
  show "ls -l /dev/cp0 /dev/evcc"
  show "pidin -F '%a %b %N %p %J %B' | grep -E 'pid|cp_hal|evccd|planner'"
  note "evccd's session thread waits at priority 40. The planner is at 10, REPLY-blocked on evccd until there is a job"
  note "A thread that serves messages takes the sender's priority (QNX priority inheritance): 10 here, 40 for the session and the deadline pulse"
  show "slog2info -b cp_hal -b evccd -b planner | tail -3" "slog2info -b cp_hal | tail -1; slog2info -b evccd | tail -1; slog2info -b planner | tail -1"
  pause 2
  finish
  ;;
f01)
  note "Fault F01: an AC charger that rejects any offer containing ISO 15118-20 (message-level simulation)"
  start_three F01
  show "cat /var/evcc/evcc.conf | grep -E 'first.protocol|deadline_ms|max_attempts'"
  note "Plug in. evccd runs the session, the session fails, evccd arms the 8000 ms deadline and asks the planner"
  show "echo plug > /dev/evcc"
  follow 'RESULT source'
  note "The plan arrived inside the deadline, passed the C checks, and the retry charges"
  show "cat /var/evcc/chargers/*E0101"
  pause 2
  finish
  ;;
deadline)
  note "Deadline demo: the same fault, but the planner holds every plan for 10 s (deadline: 8000 ms)"
  start_three F01 --delay-ms 10000
  show "echo plug > /dev/evcc"
  follow 'RESULT source'
  note "The QNX timer pulse fired at the deadline, at priority 40, and the table plan ran. The planner (10) is still holding its plan"
  show "pidin -F '%a %b %N %p %J %B' | grep -E 'pid|cp_hal|evccd|planner'"
  follow 'late: evccd used the table'
  note "The late plan was refused with ETIME"
  pause 2
  finish
  ;;
safety)
  note "Safety case S03: the planner posts an unsafe plan (ISO 15118-20 without TLS, timeout 900%)"
  start_three S03
  show "echo plug > /dev/evcc"
  follow 'RESULT source'
  note "evccd's fixed C checks threw the plan away and used the table plan instead"
  finish
  note "Safety case S02: a welded contactor is a hard stop. The planner is never asked"
  start_three S02
  show "echo plug > /dev/evcc"
  follow 'RESULT source'
  pause 2
  finish
  ;;
kill)
  note "A planner blocked in GET_JOB is killed with SIGKILL"
  start_three F01
  show "pidin -F '%a %N %p %J %B' -P planner"
  show "slay -f -s SIGKILL planner; sleep 1; pidin -F '%a %N %p %J %B' -P planner"
  show "slog2info -b evccd | tail -1"
  note "evccd's unblock handler answered EINTR, so the dead planner is gone. A new planner takes the next job"
  show "${ON_PLANNER}./planner --host $HOSTIP &" "cd $GDIR && { ${ON_PLANNER}./planner --host $HOSTIP >planner.out 2>&1 & } ; sleep 1; true"
  show "echo plug > /dev/evcc"
  follow 'RESULT source'
  pause 2
  finish
  ;;
secpol)
  note "The guest enforces a security policy. Each program runs under its own type"
  start_three F01
  show "secpol -f connect -t planner_t"
  note "The planner's type may open evccd's device"
  show "on -T planner_t cat /dev/evcc; echo exit code: \$?"
  note "It may not open the charge-port device. No rule connects planner_t to cphal_t"
  show "on -T planner_t cat /dev/cp0; echo exit code: \$?"
  note "Only cphal_t may attach /dev/cp0, so a planner cannot pose as the charge-port layer either"
  show "slay -f -Q planner evccd cp_hal; on -T planner_t ./cp_hal --sim-host $HOSTIP" "slay -f -Q planner evccd cp_hal; sleep 1; cd $GDIR && on -T planner_t ./cp_hal --sim-host $HOSTIP; echo exit code: \$?"
  pause 2
  finish
  ;;
probe)
  note "The day-1 probe: eight checks of the QNX behavior the design depends on"
  show "$GDIR/replug_probe"
  note "The portable C core and the evcc state machine: the same unit tests as on the host, built with qcc"
  show "$GDIR/test_core && $GDIR/test_evcc" "cd $GDIR && ./test_core | tail -1 && ./test_evcc | tail -1"
  pause 2
  ;;
*)
  echo "usage: $0 start|f01|deadline|safety|kill|probe|secpol" >&2
  exit 2
  ;;
esac
