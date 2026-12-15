#!/usr/bin/env bash
# The app's repository setup for gitlab.com, the counterpart of `init.sh` (GitHub): same arguments, same contract.
# Run from the project's folder by the setup session, following `instructions.md` next to it.
#
#   bash init-gitlab.sh --test <command> [--install <command>] [--base <branch>] [--zones <text>] [--dev-local <text>]
#                       [--doc <text>] [--badge yes|no] [--design chef|auto] [--screens <folder,…>]
#                       [--steps labels,request] [--tickets-project <group/project>]
#
# A project's tickets and its code may live on two providers, so the work is in two steps, each run by the script of
# the provider that serves it (`--steps`, both by default):
#   labels   the labels of the catalogue (labels.tsv) on the GitLab project where the tickets live
#            (`--tickets-project`, default: the project of `origin`), created if absent, the description corrected if present;
#   request  the setup commit (written by bindings.sh, as init.sh does) pushed on `brigade/init` and opened as a merge
#            request against the integration branch of `origin`, a gitlab.com project: the user merges it.
# Each step is convergent. The user's checkout is never touched. Authentication is glab's (`glab auth login`, or GITLAB_TOKEN).
#
# Last line on stdout: `pr <url>` (the merge request), or `unchanged`. Anything else goes to stderr.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STEPS="labels,request"; TICKETS_PROJECT=""
TEST=""; INSTALL=""; BASE=""; ZONES=""; DEV_LOCAL=""; DOC=""; BADGE=""; DESIGN=""; SCREENS=""
SITE_URL="https://benomite.github.io/brigade/"
while [ $# -gt 0 ]; do
  case "$1" in
    --test) TEST="${2:-}"; shift 2 ;;
    --install) INSTALL="${2:-}"; shift 2 ;;
    --base) BASE="${2:-}"; shift 2 ;;
    --zones) ZONES="${2:-}"; shift 2 ;;
    --dev-local) DEV_LOCAL="${2:-}"; shift 2 ;;
    --doc) DOC="${2:-}"; shift 2 ;;
    --badge) BADGE="${2:-}"; shift 2 ;;
    --design) DESIGN="${2:-}"; shift 2 ;;
    --screens) SCREENS="${2:-}"; shift 2 ;;
    --steps) STEPS="${2:-}"; shift 2 ;;
    --tickets-project) TICKETS_PROJECT="${2:-}"; shift 2 ;;
    *) echo "brigade init-gitlab: unknown argument: $1" >&2; exit 64 ;;
  esac
done
case "$BADGE" in ""|yes|no) ;; *) echo "brigade init-gitlab: --badge is yes or no" >&2; exit 64 ;; esac
case "$DESIGN" in ""|chef|auto) ;; *) echo "brigade init-gitlab: --design is chef or auto" >&2; exit 64 ;; esac
[ "$DESIGN" != chef ] || [ -n "$SCREENS" ] || { echo "brigade init-gitlab: --design chef needs --screens (the folders of the screens)" >&2; exit 64; }
has() { case ",$STEPS," in *",$1,"*) return 0 ;; *) return 1 ;; esac; }
for STEP in ${STEPS//,/ }; do case "$STEP" in labels|request) ;; *) echo "brigade init-gitlab: --steps is labels, request or labels,request" >&2; exit 64 ;; esac; done
! has request || [ -n "$TEST" ] || { echo "brigade init-gitlab: --test is required (the command that runs the project tests)" >&2; exit 64; }

ROOT="$(git rev-parse --show-toplevel)" || { echo "brigade init-gitlab: not in a git repository" >&2; exit 1; }
cd "$ROOT"
glab auth status >/dev/null 2>&1 || { echo "brigade init-gitlab: glab is not signed in to gitlab.com (glab auth login)" >&2; exit 1; }
# The `group/project` path of a gitlab.com remote URL (https or ssh form).
ORIGIN_URL="$(git config --get remote.origin.url 2>/dev/null || true)"
PATH_OF_ORIGIN="$(printf '%s' "$ORIGIN_URL" | sed -E 's#^(https?://([^@/]*@)?|ssh://git@|git@)gitlab\.com[:/]##; s#\.git$##' || true)"
case "$PATH_OF_ORIGIN" in */*) ;; *) PATH_OF_ORIGIN="" ;; esac
case "$ORIGIN_URL" in *gitlab.com*) ;; *) PATH_OF_ORIGIN="" ;; esac
encode() { local s="${1//\//%2F}"; printf '%s' "${s//:/%3A}"; }
if [ -z "$BASE" ]; then
  BASE="$(git symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null | sed 's#^origin/##' || true)"
  BASE="${BASE:-main}"
fi
BRANCH="brigade/init"

if has labels; then
  TICKETS_PROJECT="${TICKETS_PROJECT:-$PATH_OF_ORIGIN}"
  [ -n "$TICKETS_PROJECT" ] || { echo "brigade init-gitlab: no project for the labels (--tickets-project <group/project>, or an \`origin\` on gitlab.com)" >&2; exit 1; }
  LABELS="projects/$(encode "$TICKETS_PROJECT")/labels"
  CATALOGUE="$HERE/labels.tsv"
  [ -s "$CATALOGUE" ] || { echo "brigade init-gitlab: the label catalogue is missing ($CATALOGUE)" >&2; exit 1; }
  # The legacy French name is renamed first, only when the new one is absent: GitLab keeps the label on its issues.
  if glab api "$LABELS/hors-cuisine" >/dev/null 2>&1 && ! glab api "$LABELS/served-elsewhere" >/dev/null 2>&1; then
    glab api -X PUT "$LABELS/hors-cuisine" -f new_name=served-elsewhere >/dev/null
  fi
  while IFS=$'\t' read -r NAME COLOR DESCRIPTION; do
    [ -n "$NAME" ] || continue
    glab api -X POST "$LABELS" -f "name=$NAME" -f "color=#$COLOR" -f "description=$DESCRIPTION" >/dev/null 2>&1 \
      || glab api -X PUT "$LABELS/$(encode "$NAME")" -f "description=$DESCRIPTION" >/dev/null
    echo "label $NAME" >&2
  done <"$CATALOGUE"
fi
has request || { echo "unchanged"; exit 0; }

[ -n "$PATH_OF_ORIGIN" ] || { echo "brigade init-gitlab: the repository has no \`origin\` remote on gitlab.com" >&2; exit 1; }
git fetch --quiet origin "$BASE" >&2
WT="$(mktemp -d "${TMPDIR:-/tmp}/brigade-init-XXXXXX")"
rmdir "$WT"
cleanup() { git -C "$ROOT" worktree remove --force "$WT" >/dev/null 2>&1 || rm -rf "$WT"; }
trap cleanup EXIT
git worktree add --quiet -B "$BRANCH" "$WT" "origin/$BASE" >&2
cd "$WT"
. "$HERE/bindings.sh"

if git diff --cached --quiet; then
  echo "unchanged"
  exit 0
fi

git commit --quiet -m "chore: set the repository up for Brigade" -m "The bindings in CLAUDE.md, the gates and the worktree setup, written by the Brigade app's repository setup." >&2
git push --quiet --force origin "$BRANCH" >&2
MRS="projects/$(encode "$PATH_OF_ORIGIN")/merge_requests"
web_url_of_first() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s||"[]");const m=Array.isArray(j)?j[0]:j;process.stdout.write(m&&m.web_url||"")})'; }
URL="$(glab api "$MRS?state=opened&source_branch=$BRANCH" | web_url_of_first)"
if [ -z "$URL" ]; then
  URL="$(glab api -X POST "$MRS" -f "source_branch=$BRANCH" -f "target_branch=$BASE" -f "title=Set the repository up for Brigade" \
    -f "description=Written by the Brigade app's repository setup: the bindings block \`## Équipe multi-agents\` in \`CLAUDE.md\`, \`.claude/brigade/gates.sh\` and \`.claude/brigade/worktree-setup.sh\`. The labels are already on the project. Merge it: the project is set up once it is on \`$BASE\`." | web_url_of_first)"
fi
echo "pr $URL"
