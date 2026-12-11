# Sourced by every shell in the Replug take (see lib.sh, TAKE_RC). Short names for what the take types or
# starts off camera. Each one only shortens a real command (doc 15, section 0).
REPLUG_GUEST_SSH_PORT=${REPLUG_GUEST_SSH_PORT:-2305}
_guest_ssh=(-o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ConnectTimeout=10
            -o BatchMode=yes -i "${REPLUG_GUEST_KEY:-$HOME/.ssh/id_ed25519}" -p "$REPLUG_GUEST_SSH_PORT")
# replug: the repo's run script (scripts/qnx-run.sh): start, stop, push, secpol.
replug() { "$RUN_DIR/scripts/qnx-run.sh" "$@"; }
# guest: one command on the QNX 8.0 guest.
guest() { ssh -n "${_guest_ssh[@]}" root@127.0.0.1 "$@"; }
# vehicle_shell: an interactive guest shell with the prompt "qnx# " (pane B).
vehicle_shell() { ssh -t "${_guest_ssh[@]}" root@127.0.0.1 "PS1='qnx# ' exec sh -i"; }
# vehicle_log: pane A. slog2info -w follows the three programs' slog2 buffers on the guest; the filter keeps
# the time, the program name and the message, drops what was logged before it started (everything before
# slog2info's -----ONLINE----- line), and colours the planner's lines cyan. Lines are cut to the pane width.
vehicle_log() {
  ssh "${_guest_ssh[@]}" root@127.0.0.1 "slog2info -w -b cp_hal -b evccd -b planner" | awk -v cols="$(tput cols)" '
    /-----ONLINE-----/ { live = 1; next }
    !live { next }
    NF < 7 { next }
    {
      t = $3; p = $5; sub(/\*$/, "", p)
      m = $0; sub(/^[^ ]+ +[^ ]+ +[^ ]+ +[^ ]+ +[^ ]+ +[^ ]+ +/, "", m)
      line = sprintf("%s  %-7s  %s", t, p, m)
      if (length(line) > cols - 1) line = substr(line, 1, cols - 1)
      if (p == "planner") printf "\033[36m%s\033[0m\n", line
      else printf "\033[90m%s\033[0m%s\n", substr(line, 1, 14), substr(line, 15)
      fflush()
    }'
}
