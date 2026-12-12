# Sourced by every shell in the Replug take (see lib.sh, TAKE_RC). Short names for what the take types or
# starts off camera. Each one only shortens a real command (doc 15, section 0).
REPLUG_GUEST_SSH_PORT=${REPLUG_GUEST_SSH_PORT:-2305}
_guest_ssh=(-o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ConnectTimeout=10
            -o BatchMode=yes -i "${REPLUG_GUEST_KEY:-$HOME/.ssh/id_ed25519}" -p "$REPLUG_GUEST_SSH_PORT")
# replug: the repo's run script (scripts/qnx-run.sh): start, stop, push, secpol.
replug() { "$RUN_DIR/scripts/qnx-run.sh" "$@"; }
# guest: one command on the QNX 8.0 guest.
guest() { ssh -n "${_guest_ssh[@]}" root@127.0.0.1 "$@"; }
# vehicle_shell: an interactive guest shell with the prompt "qnx# " (pane B). The guest's security policy gives
# root no pseudo-terminal (/dev/ptyp*: Operation not permitted), so the shell runs over a plain ssh channel:
# the local terminal echoes what is typed, sh -i prints the prompt, and ENV sends the prompt and errors to stdout
# (sh's start-up warnings about the missing tty go to /dev/null; nothing else does).
vehicle_shell() {
  ssh -T "${_guest_ssh[@]}" root@127.0.0.1     "echo 'exec 2>&1' > /tmp/take-shrc && TERM=xterm PS1='qnx# ' ENV=/tmp/take-shrc exec sh -i 2>/dev/null"
}
# vehicle_log: pane A. slog2info -w follows the three programs' slog2 buffers on the guest, including those of
# programs started later. It first prints what the buffers already hold (earlier runs too), so the filter
# drops every line logged before it started (by the guest's clock, read in the same ssh call; demo.sh keeps
# the take away from midnight). It keeps the time, the program name and the message, colours the planner's
# lines cyan, and cuts lines to the pane width. The host's address on QEMU's user network (10.0.2.2, with the
# simulator's and the bridge's ports) is shown as "the host": it is the same on every QEMU guest and says
# nothing the words do not.
vehicle_log() {
  ssh "${_guest_ssh[@]}" root@127.0.0.1 "date +%T; exec slog2info -w -b cp_hal -b evccd -b planner" | gawk -v cols="$(tput cols)" '
    NR == 1 { since = $1; next }
    NF < 7 || $3 < since { next }
    {
      t = $3; p = $5; sub(/\*$/, "", p)
      m = $0; sub(/^[^ ]+ +[^ ]+ +[^ ]+ +[^ ]+ +[^ ]+ +[^ ]+ +/, "", m)
      gsub(/ 10[.]0[.]2[.]2:[0-9]+/, " on the host", m); gsub(/10[.]0[.]2[.]2/, "the host", m)
      line = sprintf("%s  %-7s  %s", t, p, m)
      if (length(line) > cols - 1) line = substr(line, 1, cols - 1)
      if (p == "planner") printf "\033[36m%s\033[0m\n", line
      else printf "\033[90m%s\033[0m%s\n", substr(line, 1, 14), substr(line, 15)
      fflush()
    }'
}
