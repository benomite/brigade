#!/usr/bin/env bash
# Les tests de taille sur le résultat de la fusion de la PR dans sa base (#4952).
# Usage : taille-de-la-fusion.sh <base> (dans le dépôt, sur la tête de la PR ; <base> : `origin/main`, `origin/epic/<n>`).
# Deux branches qui respectent chacune une limite peuvent la rompre ensemble (#4945) : la tête est fusionnée dans la
# base telle qu'elle est maintenant, puis les tests qui comptent du code (`// gates: compte`, tests-touches.mjs) que
# la PR change jouent sur ce résultat. Aucun fichier compté changé : rien à jouer. Une fusion en conflit est rouge.
set -euo pipefail
base="$1"
tete="$(git rev-parse HEAD)"
git -c user.name=brigade -c user.email=brigade@localhost merge --no-edit "$base" >/dev/null \
  || { echo "la fusion de la PR dans $base est en conflit" >&2; exit 1; }
changes="$(git diff --name-only "$base" HEAD)"
tests="$(printf '%s\n' "$changes" | node .claude/brigade/tests-touches.mjs --compte)"
if [ -z "$tests" ]; then echo "aucun fichier compté par un test de taille ne change"; exit 0; fi
echo "fusion de $tete dans $base ; tests de taille : $(echo $tests)"
for zone in runtime app; do
  liste="$(printf '%s\n' "$tests" | sed -n "s|^$zone/||p" | tr '\n' ' ')"
  [ -n "${liste// /}" ] || continue
  (cd "$zone" && node --test --test-force-exit $liste)
done
