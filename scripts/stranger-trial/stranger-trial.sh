#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "usage: $0 macos|linux" >&2
  exit 2
}

need() {
  command -v "$1" >/dev/null || { echo "missing on this computer: $1 ($2)" >&2; exit 1; }
}

refuse() {
  echo "$1" >&2
  exit 1
}

host_os() {
  case "$(uname -s)" in
    Linux) echo linux ;;
    Darwin) echo macos ;;
    MINGW*|MSYS*|CYGWIN*) echo windows ;;
    *) uname -s ;;
  esac
}

host_arch() {
  case "$(uname -m)" in
    x86_64|amd64) echo x86_64 ;;
    arm64|aarch64) echo arm64 ;;
    *) uname -m ;;
  esac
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
    arch="$(host_arch)"
    case "$arch" in
      x86_64) image_args=(ubuntu "$LINUX_RELEASE") ;;
      arm64) image_args=(--arch aarch64 ubuntu "$LINUX_RELEASE") ;;
      *) refuse "linux trial needs an x86_64 or arm64 computer, this one is $arch" ;;
    esac
    case "$(host_os)" in
      linux)
        hypervisor="KVM"
        display="gtk"
        kvm_device="${STRANGER_TRIAL_KVM_DEVICE:-/dev/kvm}"
        [ -r "$kvm_device" ] && [ -w "$kvm_device" ] || refuse "linux trial needs KVM: $kvm_device is missing or not usable by this user (turn on virtualization in the firmware, and add this user to the kvm group)"
        ;;
      macos)
        hypervisor="Hypervisor.framework"
        display="cocoa"
        [ "$(sysctl -n kern.hv_support)" = "1" ] || refuse "linux trial needs Hypervisor.framework: this Mac does not offer it (kern.hv_support is not 1)"
        ;;
      windows)
        need wsl.exe "the linux trial runs inside WSL 2 on Windows: wsl --install"
        exec wsl.exe -e bash -c 'exec bash "$(wslpath -u "$1")" linux' _ "$(cygpath -w "$0")"
        ;;
      *) refuse "linux trial needs a Linux, macOS or Windows computer, this one is $(host_os)" ;;
    esac
    need quickget "the linux trial makes its machine with quickget, from the quickemu package"
    need quickemu "the linux trial plays its machine with quickemu"
    echo "linux trial on $(host_os)/$arch: image ubuntu $LINUX_RELEASE ($arch), hypervisor $hypervisor, played by quickemu"
    machine_dir="$(mktemp -d -t "$machine.XXXXXX")"
    vm_name="ubuntu-$LINUX_RELEASE"
    destroy() { (cd "$machine_dir" && quickemu --vm "$vm_name.conf" --kill) >/dev/null 2>&1 || true; rm -rf "$machine_dir"; }
    create() { (cd "$machine_dir" && quickget "${image_args[@]}"); }
    play() {
      (cd "$machine_dir" && quickemu --vm "$vm_name.conf" --display "$display")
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
