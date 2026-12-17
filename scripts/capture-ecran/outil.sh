#!/bin/sh
# Le lanceur des outils déclarés `capture` et `drive` (.brigade/tools.json) : la cuisine les lance depuis la copie de la branche de base,
# dans $BRIGADE_WORKTREE (là où les fichiers écrits sont rendus au cook), et $BRIGADE_SOURCE est le worktree du cook, dont la vue est rendue.
#   outil.sh capture <écran> <fichier.png> | --gallery <dossier>      outil.sh drive <écran> <étape>…
set -eu
case "${1:-}" in capture | drive) ;; *) echo "usage: outil.sh capture|drive <argument…>" >&2; exit 2 ;; esac
tool=$1
shift
cd "${BRIGADE_WORKTREE:?BRIGADE_WORKTREE manque : cet outil est lancé par la cuisine}"
exec node "$(dirname "$0")/$tool.ts" "$@"
