#!/bin/sh
# One agent as the kitchen launches it: `claude -p` in a bwrap with its own pid namespace, sharing /tmp and the
# project's Claude directory with the other agents.
# Usage: agent.sh <exp dir> <name> <port> [VAR=value...] (AGENT_CFG: another Claude directory)
exp=$1 name=$2 port=$3
shift 3
mkdir -p "$exp/$name"
exec bwrap --die-with-parent --unshare-pid --ro-bind / / --dev /dev --proc /proc \
  --bind "$exp/tmp" /tmp --bind "$exp" "$exp" --chdir "$exp/$name" -- \
  env CLAUDE_CONFIG_DIR="${AGENT_CFG:-$exp/cfg}" ANTHROPIC_BASE_URL="http://127.0.0.1:$port" ANTHROPIC_API_KEY=sk-ant-fake \
  NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost CLAUDE_CODE_DISABLE_AUTO_MEMORY=1 "$@" \
  claude -p go --output-format stream-json --verbose --model opus --effort low --permission-mode bypassPermissions \
  --setting-sources "" --disable-slash-commands --strict-mcp-config --debug-file "$exp/$name.debug" \
  < /dev/null > "$exp/$name.stream" 2>&1
