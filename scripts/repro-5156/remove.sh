#!/bin/sh
# The repeatable case of #5156. A real `claude` (no quota: fake-api.mjs answers for the model) runs as the kitchen
# launches it (agent.sh: bwrap, its own pid namespace, the shared /tmp) $TICKS commands (`FAKE_CMD`, N = their number);
# after $WAIT s, <action> runs on that /tmp ($T). Its log says each command's result.
# Usage: remove.sh <exp dir> <action> [VAR=value given to claude...]
#   FAKE_CMD='echo tick N' TICKS=300 WAIT=3 ./remove.sh /tmp/x 'end=$(($(date +%s)+3)); while [ $(date +%s) -lt $end ]; do rm -rf $T/claude-$(id -u); mkdir -p $T/claude-$(id -u); done'
#   the same, with CLAUDE_CODE_TMPDIR=/tmp/brigade-cc/c0123456789 at the end: the kitchen's fix since #5156.
here=$(cd "$(dirname "$0")" && pwd)
exp=$1 action=$2
shift 2
rm -rf "$exp" && mkdir -p "$exp/tmp" "$exp/cfg"
node "$here/fake-api.mjs" 18782 "$exp/a.log" ${TICKS:-12} 1 & api=$!
sleep 1
(timeout 100 "$here/agent.sh" "$exp" a 18782 "$@"; echo "A EXIT $?" >> "$exp/a.log") &
sleep ${WAIT:-4.5}
echo "$(date -u +%T.%N) action: $action" >> "$exp/a.log"
T="$exp/tmp" sh -c "$action" >> "$exp/a.log" 2>&1
wait %2 2>/dev/null
sleep 1
kill $api
cut -c1-220 "$exp/a.log"
