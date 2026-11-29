#!/usr/bin/env bash
# Doublure de `claude`, sans réseau ni quota. Exécutable, pour servir tel quel de
# BRIGADE_CLAUDE_BIN. Ses arguments ne changent pas ce qu'elle joue, sauf
# `auth status` et `--version`.
#
# En shell, parce que la suite la lance des centaines de fois et qu'un Node qui
# démarre coûte vingt millisecondes de processeur avant sa première ligne.
#
# FAUX_CLAUDE : le scénario joué. `fini` : deux tours, un résultat, code 0.
#
# FAUX_CLAUDE_TEMOIN : un répertoire, qui existe. Chaque lancement y dépose un
# fichier — son répertoire, ses arguments et son environnement, séparés par des
# octets nuls — puis inscrit le nom de ce fichier dans `ordre`. Une ligne
# d'`ordre` est assez courte pour s'écrire d'un seul geste : des cooks partis de
# front ne s'y mélangent pas. `lancementsDuFauxClaude` (outils.ts) le relit.
set -u

# `claude --version` : une version qui lit toute la configuration du bac à
# sable — une cuisine ouverte sur un Mac l'éprouve avant de s'ouvrir.
if [ "${1:-}" = --version ]; then
  echo "2.1.300 (Claude Code)"
  exit 0
fi

# `claude auth status` : la session de la machine, sans appel au modèle. Un
# jeton longue durée dans CLAUDE_CODE_OAUTH_TOKEN connecte, session ou non.
if [ "${1:-}" = auth ] && [ "${2:-}" = status ]; then
  if [ -n "${CLAUDE_CODE_OAUTH_TOKEN:-}" ]; then
    echo '{"loggedIn":true,"authMethod":"oauth_token"}'
    exit 0
  fi
  echo '{"loggedIn":true,"authMethod":"claude.ai"}'
  exit 0
fi

if [ -n "${FAUX_CLAUDE_TEMOIN:-}" ]; then
  lancement="$$-$RANDOM"
  {
    printf '%s\0%s\0' "$(pwd -P)" "$#"
    [ "$#" -eq 0 ] || printf '%s\0' "$@"
    for variable in $(compgen -e); do
      # Celles que le shell se donne à lui-même : `claude` ne les recevrait pas.
      case "$variable" in _ | SHLVL | PWD | OLDPWD) continue ;; esac
      printf '%s\0%s\0' "$variable" "${!variable}"
    done
  } >"$FAUX_CLAUDE_TEMOIN/$lancement"
  # La consigne d'un cook (`-p` seul, #3655) arrive sur l'entrée, que le
  # lanceur ferme : elle se note à côté, `<lancement>.entree`.
  if [ "${1:-}" = -p ] && [ "${2:-}" = --output-format ]; then
    cat >"$FAUX_CLAUDE_TEMOIN/$lancement.entree"
  fi
  echo "$lancement" >>"$FAUX_CLAUDE_TEMOIN/ordre"
fi

case "${FAUX_CLAUDE:-}" in
  fini)
    for tour in 1 2; do
      printf '{"type":"assistant","message":{"id":"msg_%d","role":"assistant","usage":{"input_tokens":3,"output_tokens":7}}}\n' "$tour"
    done
    printf '{"type":"result","subtype":"success","is_error":false,"num_turns":2,"result":""}\n'
    ;;
  *)
    echo "faux claude : scénario inconnu « ${FAUX_CLAUDE:-} »" >&2
    exit 64
    ;;
esac
