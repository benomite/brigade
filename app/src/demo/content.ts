// Le contenu du dépôt de démonstration : un petit projet Node avec une vraie commande de test, ce que
// `setup/init.sh` écrit d'un dépôt préparé (le bloc `## Équipe multi-agents` de CLAUDE.md, `gates.sh` et
// `worktree-setup.sh`), un `.brigade/kitchen.json` en `design: auto`, et la CI que la cuisine exige sur une PR.
// Il vit ici, dans le paquet de l'app : aucun dépôt modèle à part, et rien n'y demande la session de préparation
// de l'app — la démo saute la PR de préparation, qui prend de quelques minutes à une heure.
//
// L'attente de la fusion du chef (le critère « je vois sa PR prête à fusionner, et je la fusionne ») passe par ce
// que le runtime sait déjà : une PR qui touche une zone à risque de `.brigade/kitchen.json` n'est fusionnée que sur
// la fusion du chef (docs/runtime/README.md, « The chef's approval »). La zone est `src/`, que le ticket de démo change.
export const TEST_COMMAND = "npm test";
export const BASE = "main";
export const MARKER = ".brigade/demo";

export const DEMO_TITLE = "Make the greeting friendlier";
export const DEMO_BODY = `The greeting is too curt. Change \`greeting()\` in \`src/greeting.js\` so it returns \`Hello, world!\` instead of \`Hello\`, and update its test in \`test/greeting.test.js\` to match.

A one-line change and its test: this ticket is the Brigade demo, a cook does it in a few minutes. When its pull request is ready, merge it yourself.`;

// Ce que le cook du ticket de démo lit : un modèle et un effort déjà posés, et `fire`, pour que la cuisine le prenne tout de suite.
export const DEMO_LABELS = ["fire", "model:sonnet", "effort:low", "prio:1"];

const GATES = `#!/usr/bin/env bash
# The project's gates. The exit code IS the verdict: 0 = green.
# Usage: gates.sh [<worktree>]   (default: the root of the current repository)
set -euo pipefail
WT="\${1:-\$(git rev-parse --show-toplevel)}"
cd "\$WT"
${TEST_COMMAND}
`;

const WORKTREE_SETUP = `#!/usr/bin/env bash
# Makes a worktree runnable. On stdout, only \`export\` lines: the caller evaluates them.
# Usage: worktree-setup.sh <n> <worktree>
set -euo pipefail
N="$1"; WT="$2"
: # nothing to install
`;

const CLAUDE = `# brigade-demo

A tiny project for trying Brigade: one function and its test.

## Équipe multi-agents (plugin brigade)

The bold labels of the bindings below stay in French: Brigade looks them up by these exact words.

- **Branche d'intégration** : \`${BASE}\`
- **Worktrees** : \`<parent of the repo>/brigade-demo-wt/<n>-<slug>\` — a sibling of the repo, the parent is computed (\`dirname "$(git rev-parse --show-toplevel)"\`)
- **Setup worktree** : \`.claude/brigade/worktree-setup.sh <n> <WT>\`
- **Gates** : \`.claude/brigade/gates.sh <WT>\`
- **Zones de fichiers** : the whole repository, one zone
- **Dev local** : tests: \`${TEST_COMMAND}\`
- **Doc vivante** : none
`;

const CI = `name: CI
on:
  pull_request:
  push:
    branches: [${BASE}]
jobs:
  tests:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: .claude/brigade/gates.sh
`;

// path → [content, executable]
export const CONTENT: Record<string, [string, boolean]> = {
  "README.md": ["# brigade-demo\n\nA tiny project the Brigade app made for you, to see a ticket cooked and merged.\n", false],
  "CLAUDE.md": [CLAUDE, false],
  "package.json": [`${JSON.stringify({ name: "brigade-demo", version: "1.0.0", private: true, type: "module", scripts: { test: "node --test" } }, null, 2)}\n`, false],
  "src/greeting.js": ["export const greeting = () => \"Hello\";\n", false],
  "test/greeting.test.js": ["import assert from \"node:assert/strict\";\nimport { test } from \"node:test\";\nimport { greeting } from \"../src/greeting.js\";\n\ntest(\"greets\", () => {\n  assert.equal(greeting(), \"Hello\");\n});\n", false],
  ".claude/brigade/gates.sh": [GATES, true],
  ".claude/brigade/worktree-setup.sh": [WORKTREE_SETUP, true],
  ".brigade/kitchen.json": [`${JSON.stringify({ risk: ["src/"], design: "auto" })}\n`, false],
  [MARKER]: ["created by the Brigade app\n", false],
  ".github/workflows/ci.yml": [CI, false],
};
