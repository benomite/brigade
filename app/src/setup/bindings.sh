# Sourced by init.sh and init-gitlab.sh, inside their throwaway worktree on `brigade/init`: writes the setup files
# (the bindings block, the gates, the worktree setup, the network list, the badge, the design) and stages them.
# It reads the variables of its caller (ROOT BASE TEST INSTALL ZONES DEV_LOCAL DOC BADGE DESIGN SCREENS SITE_URL).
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
# The design setting, merged into the kitchen's file: its other keys stay.
if [ -n "$DESIGN" ]; then
  mkdir -p .brigade
  DESIGN="$DESIGN" SCREENS="$SCREENS" node -e 'const f=".brigade/kitchen.json",fs=require("fs"),k=fs.existsSync(f)?JSON.parse(fs.readFileSync(f,"utf8")):{};k.design=process.env.DESIGN;if(k.design==="chef")k.screens=process.env.SCREENS.split(",").map(s=>s.trim()).filter(Boolean);else delete k.screens;fs.writeFileSync(f,JSON.stringify(k,null,2)+"\n")'
  git add .brigade/kitchen.json
fi
chmod +x .claude/brigade/gates.sh .claude/brigade/worktree-setup.sh
git add CLAUDE.md .claude/brigade/gates.sh .claude/brigade/worktree-setup.sh
# The executable bit is recorded even where the file system does not keep it (Windows).
git update-index --chmod=+x .claude/brigade/gates.sh .claude/brigade/worktree-setup.sh
