#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "usage: $0 macos|linux" >&2
  exit 2
}

need() {
  command -v "$1" >/dev/null || { echo "missing on this computer: $1 ($2)" >&2; exit 1; }
}

MACOS_IMAGE="ghcr.io/cirruslabs/macos-sequoia-vanilla:latest"
LINUX_RELEASE="24.04"

target="${1:-}"
machine="stranger-trial-${target}-$(date +%Y%m%d-%H%M%S)-$$"

case "$target" in
  macos)
    [ "$(uname -s)-$(uname -m)" = "Darwin-arm64" ] || { echo "macos trial needs a Mac on Apple silicon" >&2; exit 1; }
    need tart "brew install cirruslabs/cli/tart"
    destroy() { tart stop "$machine" 2>/dev/null || true; tart delete "$machine"; }
    create() { tart clone "$MACOS_IMAGE" "$machine"; }
    play() { tart run "$machine"; }
    ;;
  linux)
    [ "$(uname -m)" = "x86_64" ] || { echo "linux trial needs an x64 computer" >&2; exit 1; }
    need quickget "apt install quickemu, or see https://github.com/quickemu-project/quickemu"
    need quickemu "apt install quickemu, or see https://github.com/quickemu-project/quickemu"
    machine_dir="$(mktemp -d -t "$machine.XXXXXX")"
    vm_name="ubuntu-$LINUX_RELEASE"
    destroy() { (cd "$machine_dir" && quickemu --vm "$vm_name.conf" --kill) >/dev/null 2>&1 || true; rm -rf "$machine_dir"; }
    create() { (cd "$machine_dir" && quickget ubuntu "$LINUX_RELEASE"); }
    play() {
      (cd "$machine_dir" && quickemu --vm "$vm_name.conf" --display gtk)
      local pid poll="${STRANGER_TRIAL_POLL:-2}"
      pid="$(cat "$machine_dir/$vm_name/$vm_name.pid")"
      while kill -0 "$pid" 2>/dev/null; do sleep "$poll"; done
    }
    ;;
  *)
    usage
    ;;
esac

trap destroy EXIT
create
echo "machine $machine is ready: the trial starts at the repository page, see docs/stranger-trial.md"
play
echo "machine $machine destroyed on exit"
