#!/usr/bin/env bash
# The app's repository setup, the part that writes: sets a repository up for Brigade on
# the app's own path — no box, no ssh, no plugin. Run from the project's folder by the setup session,
# following `instructions.md` next to it, once it has settled what it cannot compute (the test command).
# It speaks to the project's services only through the kitchen's gestures (`--node` and `--gestures`: the command of
# app/src/gestures/gestures.ts): the labels go to the ticket store, the setup pull request to the code host. What it does itself is git.
#
#   bash init.sh --node <node> --gestures <gestures.ts> --test <command> [--install <command>] [--base <branch>]
#                [--zones <text>] [--dev-local <text>] [--doc <text>] [--badge yes|no]
#                [--design chef|auto] [--screens <folder,folder,…>]
#                [--ticket-store github|gitlab] [--code-host github|gitlab] [--tickets-repository <project>]
#
# What it does, each step convergent — replayed, it only fills what is missing:
#   1. the labels of the catalogue (labels.tsv), in the ticket store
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
#   3. a commit, a push and a delivery (pull request) against the integration branch: the user merges it.
# The user's checkout is never touched: no branch switched, no file written in it.
#
# Last line on stdout: `pr <url>`, or `unchanged` when the integration branch already carries all
# of it. Anything else goes to stderr. Exit code 0 only when one of the two was reached.
set -euo pipefail

NODE=""; GESTURES=""; TEST=""; INSTALL=""; BASE=""; ZONES=""; DEV_LOCAL=""; DOC=""; BADGE=""; DESIGN=""; SCREENS=""; TICKET_STORE=""; CODE_HOST=""; TICKETS_REPOSITORY=""
# The canonical site URL (the `canonical` link of site/index.html) and the two badge images, served by
# that site from site/ (site/badge-cooked-by-brigade-{clair,sombre}.svg).
SITE_URL="https://benomite.github.io/brigade/"
while [ $# -gt 0 ]; do
  case "$1" in
    --node) NODE="${2:-}"; shift 2 ;;
    --gestures) GESTURES="${2:-}"; shift 2 ;;
    --test) TEST="${2:-}"; shift 2 ;;
    --install) INSTALL="${2:-}"; shift 2 ;;
    --base) BASE="${2:-}"; shift 2 ;;
    --zones) ZONES="${2:-}"; shift 2 ;;
    --dev-local) DEV_LOCAL="${2:-}"; shift 2 ;;
    --doc) DOC="${2:-}"; shift 2 ;;
    --badge) BADGE="${2:-}"; shift 2 ;;
    --design) DESIGN="${2:-}"; shift 2 ;;
    --screens) SCREENS="${2:-}"; shift 2 ;;
    --ticket-store) TICKET_STORE="${2:-}"; shift 2 ;;
    --code-host) CODE_HOST="${2:-}"; shift 2 ;;
    --tickets-repository) TICKETS_REPOSITORY="${2:-}"; shift 2 ;;
    *) echo "brigade init: unknown argument: $1" >&2; exit 64 ;;
  esac
done
case "$BADGE" in ""|yes|no) ;; *) echo "brigade init: --badge is yes or no" >&2; exit 64 ;; esac
# The services the project runs on (GitHub's on both when not said): what the gestures below run with, and what `.brigade/kitchen.json` declares.
case "$TICKET_STORE" in ""|github|gitlab) ;; *) echo "brigade init: --ticket-store is github or gitlab" >&2; exit 64 ;; esac
case "$CODE_HOST" in ""|github|gitlab) ;; *) echo "brigade init: --code-host is github or gitlab" >&2; exit 64 ;; esac
[ -z "$TICKET_STORE" ] || export BRIGADE_TICKET_STORE="$TICKET_STORE"
[ -z "$CODE_HOST" ] || export BRIGADE_CODE_HOST="$CODE_HOST"
[ -z "$TICKETS_REPOSITORY" ] || export BRIGADE_TICKET_REPOSITORY="$TICKETS_REPOSITORY"
case "$DESIGN" in ""|chef|auto) ;; *) echo "brigade init: --design is chef or auto" >&2; exit 64 ;; esac
[ "$DESIGN" != chef ] || [ -n "$SCREENS" ] || { echo "brigade init: --design chef needs --screens (the folders of the screens)" >&2; exit 64; }
# A gate that runs nothing is a false green: the session asks the user rather than guessing.
[ -n "$NODE" ] && [ -n "$GESTURES" ] || { echo "brigade init: --node and --gestures are required (the command of the kitchen's gestures)" >&2; exit 64; }
[ -n "$TEST" ] || { echo "brigade init: --test is required (the command that runs the project tests)" >&2; exit 64; }

ROOT="$(git rev-parse --show-toplevel)" || { echo "brigade init: not in a git repository" >&2; exit 1; }
cd "$ROOT"
git remote get-url origin >/dev/null 2>&1 || { echo "brigade init: the repository has no \`origin\` remote" >&2; exit 1; }
# The kitchen's gestures, on the repository of this folder (`.`): the services of the project, whatever provider serves them.
gesture() { "$NODE" "$GESTURES" . "$@"; }
gesture account status >/dev/null || { echo "brigade init: not signed in to the project's services" >&2; exit 1; }
if [ -z "$BASE" ]; then
  BASE="$(git symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null | sed 's#^origin/##' || true)"
  BASE="${BASE:-main}"
fi
BRANCH="brigade/init"
# 1. The labels: the catalogue (labels.tsv next to this script), each created if absent, its description corrected if present — a present
# label keeps its colour. The ticket store renames the legacy French name first, only when the new one is absent: its tickets keep it.
CATALOGUE="$(dirname "${BASH_SOURCE[0]}")/labels.tsv"
[ -s "$CATALOGUE" ] || { echo "brigade init: the label catalogue is missing ($CATALOGUE)" >&2; exit 1; }
gesture ticket ensure-labels "$CATALOGUE" >&2 || { echo "brigade init: the labels could not be put in place" >&2; exit 1; }
# 2. The files, in a throwaway worktree.
git fetch --quiet origin "$BASE" >&2
WT="$(mktemp -d "${TMPDIR:-/tmp}/brigade-init-XXXXXX")"
rmdir "$WT"
cleanup() { git -C "$ROOT" worktree remove --force "$WT" >/dev/null 2>&1 || rm -rf "$WT"; }
trap cleanup EXIT
git worktree add --quiet -B "$BRANCH" "$WT" "origin/$BASE" >&2
cd "$WT"
mkdir -p .claude/brigade
if ! grep -q '^## Équipe multi-agents' CLAUDE.md 2>/dev/null; then
  NAME="$(basename "$ROOT")"
  {
    if [ -s CLAUDE.md ]; then
      [ -z "$(tail -c1 CLAUDE.md)" ] || echo
      echo
    fi
    echo "## Équipe multi-agents (plugin brigade)"
    echo
    echo "The bold labels of the bindings below stay in French: Brigade looks them up by these exact words."
    echo
    echo "- **Branche d'intégration** : \`$BASE\`"
    echo "- **Worktrees** : \`<parent of the repo>/$NAME-wt/<n>-<slug>\` — a sibling of the repo, the parent is computed (\`dirname \"\$(git rev-parse --show-toplevel)\"\`)"
    echo "- **Setup worktree** : \`.claude/brigade/worktree-setup.sh <n> <WT>\`"
    echo "- **Gates** : \`.claude/brigade/gates.sh <WT>\`"
    echo "- **Zones de fichiers** : ${ZONES:-the whole repository, one zone}"
    echo "- **Dev local** : ${DEV_LOCAL:-tests: \`$TEST\`}"
    echo "- **Doc vivante** : ${DOC:-none}"
  } >>CLAUDE.md
  echo "written: CLAUDE.md, the bindings block" >&2
else
  echo "unchanged: CLAUDE.md already carries the bindings block" >&2
fi
if [ ! -e .claude/brigade/gates.sh ]; then
  cat >.claude/brigade/gates.sh <<GATES
#!/usr/bin/env bash
# The project's gates. The exit code IS the verdict: 0 = green.
# Usage: gates.sh [<worktree>]   (default: the root of the current repository)
set -euo pipefail
WT="\${1:-\$(git rev-parse --show-toplevel)}"
cd "\$WT"
$TEST
GATES
  echo "written: .claude/brigade/gates.sh" >&2
else
  echo "unchanged: .claude/brigade/gates.sh already there" >&2
fi
if [ ! -e .claude/brigade/worktree-setup.sh ]; then
  {
    printf '%s\n' '#!/usr/bin/env bash' '# Makes a worktree runnable. On stdout, only `export` lines: the caller evaluates them.' \
      '# Usage: worktree-setup.sh <n> <worktree>' 'set -euo pipefail' 'N="$1"; WT="$2"'
    if [ -n "$INSTALL" ]; then echo "(cd \"\$WT\" && $INSTALL) >&2"; else echo ': # nothing to install'; fi
  } >.claude/brigade/worktree-setup.sh
  echo "written: .claude/brigade/worktree-setup.sh" >&2
else
  echo "unchanged: .claude/brigade/worktree-setup.sh already there" >&2
fi
# The network list: under the station's filter an install reaches only the hosts the project names, and the base list
# carries no package registry. Without its registry the install dies, node_modules stays empty, and the cooks can run
# neither the tests nor the type checker.
RESEAU=.claude/brigade/reseau
REGISTRIES=""
case "$INSTALL" in *npm*|*pnpm*|*yarn*|*npx*) REGISTRIES="registry.npmjs.org" ;; esac
case "$INSTALL" in *yarn*) REGISTRIES="$REGISTRIES registry.yarnpkg.com" ;; esac
if [ -n "$REGISTRIES" ] && [ ! -e "$RESEAU" ]; then
  printf '%s\n' "# .claude/brigade/reseau — one host per line" \
    "# The worktree setup installs the dependencies: under the station's filter, their registry must be named here." $REGISTRIES >"$RESEAU"
  git add "$RESEAU"
  echo "written: $RESEAU, the package registry the install reaches" >&2
fi
if [ -n "$REGISTRIES" ] && [ -e "$RESEAU" ]; then
  # A list that already exists without the registry: add the missing host, keep the rest.
  for HOST in $REGISTRIES; do
    if ! grep -qxF "$HOST" "$RESEAU"; then
      [ -z "$(tail -c1 "$RESEAU")" ] || echo >>"$RESEAU"
      echo "$HOST" >>"$RESEAU"
      git add "$RESEAU"
      echo "updated: $RESEAU, now names $HOST" >&2
    fi
  done
fi
# The badge: offered once. The record is what stops a second offer, whatever became of the snippet.
BADGE_RECORD=.claude/brigade/badge
if [ -n "$BADGE" ] && [ ! -e "$BADGE_RECORD" ]; then
  if [ "$BADGE" = yes ]; then
    SNIPPET="<a href=\"${SITE_URL}\"><picture><source media=\"(prefers-color-scheme: dark)\" srcset=\"${SITE_URL}badge-cooked-by-brigade-sombre.svg\"><source media=\"(prefers-color-scheme: light)\" srcset=\"${SITE_URL}badge-cooked-by-brigade-clair.svg\"><img alt=\"Cooked by Brigade\" src=\"${SITE_URL}badge-cooked-by-brigade-clair.svg\" height=\"28\"></picture></a>"
    README="$(git ls-files | grep -iE '^readme(\.md)?$' | head -1 || true)"
    README="${README:-README.md}"
    { printf '%s\n' "$SNIPPET"; if [ -f "$README" ]; then echo; cat "$README"; fi; } >"$README.new"
    mv "$README.new" "$README"
    git add "$README"
    echo "written: $README, the Cooked by Brigade badge" >&2
  fi
  echo "offered: $BADGE" >.claude/brigade/badge
  git add "$BADGE_RECORD"
else
  [ -z "$BADGE" ] || echo "unchanged: the badge was already offered" >&2
fi
# The kitchen's file, merged: the project declares the two services it runs on — the providers the session's gestures run with
# (`BRIGADE_TICKET_STORE`, `BRIGADE_CODE_HOST`, GitHub's when unset; each kept when already declared) — and the design setting when given. Its other keys stay.
mkdir -p .brigade
DESIGN="$DESIGN" SCREENS="$SCREENS" node -e 'const f=".brigade/kitchen.json",fs=require("fs"),k=fs.existsSync(f)?JSON.parse(fs.readFileSync(f,"utf8")):{},was=JSON.stringify(k);k.ticketStore??=process.env.BRIGADE_TICKET_STORE||"github";k.codeHost??=process.env.BRIGADE_CODE_HOST||"github";if(process.env.DESIGN){k.design=process.env.DESIGN;if(k.design==="chef")k.screens=process.env.SCREENS.split(",").map(s=>s.trim()).filter(Boolean);else delete k.screens}if(!fs.existsSync(f)||JSON.stringify(k)!==was)fs.writeFileSync(f,JSON.stringify(k,null,2)+"\n")'
git add .brigade/kitchen.json
chmod +x .claude/brigade/gates.sh .claude/brigade/worktree-setup.sh
git add CLAUDE.md .claude/brigade/gates.sh .claude/brigade/worktree-setup.sh
# The executable bit is recorded even where the file system does not keep it (Windows).
git update-index --chmod=+x .claude/brigade/gates.sh .claude/brigade/worktree-setup.sh

if git diff --cached --quiet; then
  echo "unchanged"
  exit 0
fi

# 3. The delivery (pull request): one already open from the branch is the answer; its address is the last word of the line.
git commit --quiet -m "chore: set the repository up for Brigade" -m "The bindings in CLAUDE.md, the gates and the worktree setup, written by the Brigade app's repository setup." >&2
git push --quiet --force origin "$BRANCH" >&2
BODY="Written by the Brigade app's repository setup: the bindings block \`## Équipe multi-agents\` in \`CLAUDE.md\`, \`.claude/brigade/gates.sh\` and \`.claude/brigade/worktree-setup.sh\`. The labels are already on the repository. Merge it: the project is set up once it is on \`$BASE\`."
OPENED="$(gesture delivery open --head "$BRANCH" --base "$BASE" --title "Set the repository up for Brigade" --body "$BODY")" || { echo "brigade init: the delivery could not be opened" >&2; exit 1; }
echo "pr ${OPENED##* }"
