#!/usr/bin/env bash
# Records the terminal clips for the video in video/clips/: one asciinema
# .cast and one plain-text transcript (the same session, colors removed) per
# flow of scripts/qnx-demo.sh. Needs asciinema 2.x, the guest up and
# `scripts/qnx-run.sh push` done. About 4 minutes. Makes no model call.
#
#   scripts/qnx-clips.sh            all seven clips
#   scripts/qnx-clips.sh f01        only that flow

set -u
cd "$(dirname "$0")/.." || exit 2
mkdir -p video/clips
CLIPS="start:01-three-programs f01:02-f01-retry deadline:03-deadline safety:04-unsafe-plan-and-hard-stop kill:05-killed-planner probe:06-probe-and-unit-tests secpol:07-security-policy"
rc=0
for c in $CLIPS; do
  flow=${c%%:*}
  name=${c##*:}
  [ $# -eq 0 ] || [ "$1" = "$flow" ] || continue
  asciinema rec --overwrite -q --cols 150 --rows 40 -t "Replug on QNX 8.0: $flow" \
    -c "scripts/qnx-demo.sh $flow" "video/clips/$name.cast" </dev/null || rc=1
  asciinema cat "video/clips/$name.cast" | sed -e 's/\x1b\[[0-9;]*m//g' -e 's/\r$//' >"video/clips/$name.txt"
  echo "$name: $(wc -l <"video/clips/$name.txt") lines, $(tail -1 "video/clips/$name.cast" | cut -d, -f1 | tr -d '[') s"
done
exit $rc
