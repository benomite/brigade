#!/bin/sh
# What a fresh worktree needs before a cook starts: the folder the build tool writes in, and nothing to install.
# Called as `worktree-setup.sh <ticket number> <worktree>`.
set -e
cd "${2:-.}"
mkdir -p build
