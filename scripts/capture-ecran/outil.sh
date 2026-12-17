#!/bin/sh
# Le lanceur des outils déclarés `capture` et `drive` (.brigade/tools.json) : la cuisine les lance depuis la copie de la branche de base,
# dans $BRIGADE_WORKTREE (là où les fichiers écrits sont rendus au cook), et ils rendent l'app de la branche de base, jamais les changements du cook (son JavaScript ne tourne pas hors cloison).
#   outil.sh capture <écran> <fichier.png> | --gallery <dossier>      outil.sh drive <écran> <étape>…
set -eu
case "${1:-}" in capture | drive) ;; *) echo "usage: outil.sh capture|drive <argument…>" >&2; exit 2 ;; esac
tool=$1
shift
here=$(cd "$(dirname "$0")" && pwd)
cd "${BRIGADE_WORKTREE:?BRIGADE_WORKTREE manque : cet outil est lancé par la cuisine}"
# La copie de base n'a pas de node_modules : ceux de l'installation de la cuisine (BRIGADE_KITCHEN_REPO) y sont reliés, avec le Chromium décompressé à côté d'eux.
if [ ! -e "$here/node_modules" ] && [ -d "${BRIGADE_KITCHEN_REPO:-}/scripts/capture-ecran/node_modules" ]; then ln -s "$BRIGADE_KITCHEN_REPO/scripts/capture-ecran/node_modules" "$here/node_modules"; fi
exec node "$here/$tool.ts" "$@"
