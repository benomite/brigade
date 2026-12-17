#!/bin/sh
# Le lanceur des outils déclarés `capture` et `drive` (.brigade/tools.json) : sans secret, ils tournent dans la cloison du cook (`ask.ts`), sur son
# worktree ($BRIGADE_WORKTREE, le dossier courant), et rendent l'app/ de ce worktree : les changements du cook.
#   outil.sh capture <écran> <fichier.png> | --gallery <dossier>      outil.sh drive <écran> <étape>…
set -eu
case "${1:-}" in capture | drive) ;; *) echo "usage: outil.sh capture|drive <argument…>" >&2; exit 2 ;; esac
tool=$1
shift
here=$(cd "$(dirname "$0")" && pwd)
cd "${BRIGADE_WORKTREE:-$PWD}"
exec node "$here/$tool.ts" "$@"
