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
# La copie de base n'a pas de node_modules : ceux de l'installation de la cuisine (BRIGADE_KITCHEN_REPO) y sont reliés, avec le Chromium décompressé à côté d'eux.
if [ ! -e "$here/node_modules" ] && [ -d "${BRIGADE_KITCHEN_REPO:-}/scripts/capture-ecran/node_modules" ]; then ln -s "$BRIGADE_KITCHEN_REPO/scripts/capture-ecran/node_modules" "$here/node_modules"; fi
exec node "$here/$tool.ts" "$@"
