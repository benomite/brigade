#!/usr/bin/env bash
# The app's repository setup, the part that writes: sets a repository up for Brigade on
# the GitHub-only path — no box, no ssh, no plugin. Run from the project's folder by the setup session,
# following `instructions.md` next to it, once it has settled what it cannot compute (the test command).
#
#   bash init.sh --test <command> [--install <command>] [--base <branch>]
#                [--zones <text>] [--dev-local <text>] [--doc <text>] [--badge yes|no]
#                [--design chef|auto] [--screens <folder,folder,…>]
#                [--steps labels,request] [--tickets-repo <owner/repo>]
# A project whose tickets and code are on two providers runs each provider's script for its half: `--steps labels` puts
# the labels (on `--tickets-repo`, default `origin`), `--steps request` opens the setup pull request. For a GitLab
# project the same contract is `init-gitlab.sh`.
#
# What it does, each step convergent — replayed, it only fills what is missing:
#   1. the labels of the catalogue (labels.tsv), on GitHub
#      at once;
#   2. in a throwaway worktree on `brigade/init`, from the integration branch: the bindings block
#      `## Équipe multi-agents` at the end of `CLAUDE.md`, `.claude/brigade/gates.sh` and
#      `.claude/brigade/worktree-setup.sh` — each only if absent, nothing already there is rewritten;
#      With `--badge yes|no` (the chef's answer to "add a Cooked by Brigade badge to your README?"),
#      the badge is offered once: `yes` puts its snippet as the first content of `README.md`, `no`
#      leaves the README as it is, and either way `.claude/brigade/badge` records that it was offered.
#      That file present, the badge is never offered nor inserted again — a badge the chef deleted
#      by hand is never put back.
#      With `--design chef|auto` (+ `--screens a,b` for chef), `.brigade/kitchen.json` gets `design` and `screens`; its other keys stay.
#   3. a commit, a push and a pull request against the integration branch: the user merges it.
# The user's checkout is never touched: no branch switched, no file written in it.
#
# Last line on stdout: `pr <url>`, or `unchanged` when the integration branch already carries all
# of it. Anything else goes to stderr. Exit code 0 only when one of the two was reached.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STEPS="labels,request"; TICKETS_REPO=()
TEST=""; INSTALL=""; BASE=""; ZONES=""; DEV_LOCAL=""; DOC=""; BADGE=""; DESIGN=""; SCREENS=""
# The canonical site URL (the `canonical` link of site/index.html) and the two badge images, served by
# that site from site/ (site/badge-cooked-by-brigade-{clair,sombre}.svg).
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
    --tickets-repo) TICKETS_REPO=(-R "${2:-}"); shift 2 ;;
    *) echo "brigade init: unknown argument: $1" >&2; exit 64 ;;
  esac
done
case "$BADGE" in ""|yes|no) ;; *) echo "brigade init: --badge is yes or no" >&2; exit 64 ;; esac
case "$DESIGN" in ""|chef|auto) ;; *) echo "brigade init: --design is chef or auto" >&2; exit 64 ;; esac
[ "$DESIGN" != chef ] || [ -n "$SCREENS" ] || { echo "brigade init: --design chef needs --screens (the folders of the screens)" >&2; exit 64; }
# --steps: `labels`, `request` or both (default): a project whose tickets and code are on two providers runs each script for its half.
has() { case ",$STEPS," in *",$1,"*) return 0 ;; *) return 1 ;; esac; }
for STEP in ${STEPS//,/ }; do case "$STEP" in labels|request) ;; *) echo "brigade init: --steps is labels, request or labels,request" >&2; exit 64 ;; esac; done
# A gate that runs nothing is a false green: the session asks the user rather than guessing.
! has request || [ -n "$TEST" ] || { echo "brigade init: --test is required (the command that runs the project tests)" >&2; exit 64; }

ROOT="$(git rev-parse --show-toplevel)" || { echo "brigade init: not in a git repository" >&2; exit 1; }
cd "$ROOT"
git remote get-url origin >/dev/null 2>&1 || ! has request || { echo "brigade init: the repository has no \`origin\` remote on GitHub" >&2; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "brigade init: gh is not logged in (gh auth login)" >&2; exit 1; }
if [ -z "$BASE" ]; then
  BASE="$(git symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null | sed 's#^origin/##' || true)"
  BASE="${BASE:-main}"
fi
BRANCH="brigade/init"
# 1. The labels: the catalogue (labels.tsv next to this script),
# each created if absent, its description corrected if present — a present label keeps its colour. The
# legacy French name is renamed first, only when the new one is absent: GitHub carries the new name onto its issues.
LEGACY_SERVED_ELSEWHERE="hors-cuisine"
CATALOGUE="$HERE/labels.tsv"
[ -s "$CATALOGUE" ] || { echo "brigade init: the label catalogue is missing ($CATALOGUE)" >&2; exit 1; }
if has labels; then
EXISTING="$(gh label list ${TICKETS_REPO[@]+"${TICKETS_REPO[@]}"} --limit 200 --json name --jq '.[].name')"
if printf '%s\n' "$EXISTING" | grep -qxF "$LEGACY_SERVED_ELSEWHERE" && ! printf '%s\n' "$EXISTING" | grep -qxF 'served-elsewhere'; then
  gh label edit "$LEGACY_SERVED_ELSEWHERE" ${TICKETS_REPO[@]+"${TICKETS_REPO[@]}"} --name served-elsewhere >/dev/null
fi
while IFS=$'\t' read -r NAME COLOR DESCRIPTION; do
  [ -n "$NAME" ] || continue
  gh label create "$NAME" ${TICKETS_REPO[@]+"${TICKETS_REPO[@]}"} --color "$COLOR" --description "$DESCRIPTION" >/dev/null 2>&1 || gh label edit "$NAME" ${TICKETS_REPO[@]+"${TICKETS_REPO[@]}"} --description "$DESCRIPTION" >/dev/null
  echo "label $NAME" >&2
done <"$CATALOGUE"
fi
has request || { echo "unchanged"; exit 0; }
# 2. The files, in a throwaway worktree.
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

# 3. The pull request.
git commit --quiet -m "chore: set the repository up for Brigade" -m "The bindings in CLAUDE.md, the gates and the worktree setup, written by the Brigade app's repository setup." >&2
git push --quiet --force origin "$BRANCH" >&2
URL="$(gh pr list --head "$BRANCH" --state open --json url --jq '.[0].url // ""')"
if [ -z "$URL" ]; then
  URL="$(gh pr create --base "$BASE" --head "$BRANCH" --title "Set the repository up for Brigade" \
    --body "Written by the Brigade app's repository setup: the bindings block \`## Équipe multi-agents\` in \`CLAUDE.md\`, \`.claude/brigade/gates.sh\` and \`.claude/brigade/worktree-setup.sh\`. The labels are already on the repository. Merge it: the project is set up once it is on \`$BASE\`." | tail -1)"
fi
echo "pr $URL"
