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
LINUX_IMAGE="24.04"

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
    need multipass "snap install multipass, or brew install --cask multipass"
    destroy() { multipass delete --purge "$machine"; }
    create() { multipass launch "$LINUX_IMAGE" --name "$machine" --cpus 2 --memory 4G --disk 30G; }
    play() { multipass shell "$machine"; }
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
