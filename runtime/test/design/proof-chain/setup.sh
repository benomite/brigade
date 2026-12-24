#!/bin/sh
# The sample project's worktree setup (.claude/brigade/worktree-setup.sh <issue> <folder>): app/ is npm workspaces, installed with each workspace's own
# node_modules, unless they are already complete for its lockfile. The proof tool's own dependencies are installed here too: the project's setup prepares the folder, Brigade installs nothing (#6341).
set -eu
# The tool's own: like app/, installed once for a lockfile (a delivery's folder, which reaches no registry, gets it from what the base's setup made).
cd "$2/tools/capture"
if [ -f node_modules/.installed ] && cmp -s package-lock.json node_modules/.installed; then echo "tools/capture: node_modules already complete"; else
  echo "tools/capture: npm ci"
  npm ci --ignore-scripts --no-audit --no-fund >&2
  cp package-lock.json node_modules/.installed
fi
cd "$2/app"
if [ -f node_modules/.installed ] && cmp -s package-lock.json node_modules/.installed; then echo "app: node_modules already complete"; exit 0; fi
echo "app: npm ci"
npm ci --ignore-scripts --no-audit --no-fund >&2
cp package-lock.json node_modules/.installed
