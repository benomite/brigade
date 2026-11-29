#!/usr/bin/env bash
# Doublure de `gh` : rejoue les réponses dictées et note ses appels, sans
# réseau. Tout vit à côté du lien par lequel on l'appelle — un répertoire par
# test —, et c'est `fauxGh` (outils.ts) qui l'écrit et le relit. Tant que rien
# n'a été dicté, elle échoue comme un `gh` sans réseau.
#
# En shell, et sans lancer aucun process : la suite l'appelle des centaines de
# fois, et un Node qui démarre pour lire un JSON coûte quarante millisecondes de
# processeur. Les réponses lui arrivent donc toutes faites.
#
# `reponses` : une ligne par chemin dicté — le rang de la réponse et le chemin,
# séparés par l'octet 31. `reponse.<rang>` : la réponse entière, telle que
# `gh api --include` la rend. Un chemin non dicté est un 404.
#
# `appels/` : chaque appel y dépose un fichier — s'il porte un jeton, ce jeton,
# puis ses arguments, chacun terminé par un octet nul — puis inscrit le nom de
# ce fichier dans `ordre`. L'appel et son jeton se lisent ainsi ensemble, et une
# ligne d'`ordre` est assez courte pour s'écrire d'un seul geste : des appels
# simultanés ne s'y mélangent pas.
set -u
ICI="${BASH_SOURCE[0]%/*}"

appel="$$-$RANDOM"
{
  if [ -n "${GH_TOKEN+pose}" ]; then printf '1\0%s\0' "$GH_TOKEN"; else printf '0\0\0'; fi
  [ "$#" -eq 0 ] || printf '%s\0' "$@"
} >"$ICI/appels/$appel"
echo "$appel" >>"$ICI/appels/ordre"

if [ ! -e "$ICI/reponses" ]; then
  echo "gh: connexion impossible" >&2
  exit 1
fi

chemin=""
[ "$#" -eq 0 ] || chemin="${!#}"
trouve=non
while IFS=$'\x1f' read -r rang dicte; do
  if [ "$dicte" = "$chemin" ]; then
    trouve=oui
    le_rang="$rang"
    break
  fi
done <"$ICI/reponses"

if [ "$trouve" = non ]; then
  printf 'HTTP/2.0 404\r\n\r\n{}'
  echo "gh: HTTP 404" >&2
  exit 1
fi
reponse=""
IFS= read -r -d '' reponse <"$ICI/reponse.$le_rang" || true
printf '%s' "$reponse"
