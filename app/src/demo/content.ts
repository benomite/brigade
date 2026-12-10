// Le contenu du dépôt de démonstration : un petit projet Node avec une vraie commande de test, ce que `setup/init.sh`
// écrit d'un dépôt préparé (bloc `## Équipe multi-agents`, `gates.sh`, `worktree-setup.sh`), un `.brigade/kitchen.json`
// en `design: auto` et la CI que la cuisine exige. Il vit dans le paquet de l'app et n'appelle pas la session de préparation.
// Le chef fusionne lui-même la PR : le runtime attend sa fusion pour une PR qui touche une zone à risque de
// `.brigade/kitchen.json` (docs/runtime/README.md, « The chef's approval ») ; la zone est `src/`, que le ticket change.
export const TEST_COMMAND = "npm test";
export const BASE = "main";
export const MARKER = ".brigade/demo";

export const DEMO_TITLE = "Make the greeting friendlier";
export const DEMO_BODY = `The greeting is too curt. Change \`greeting()\` in \`src/greeting.js\` so it returns \`Hello, world!\` instead of \`Hello\`, and update its test in \`test/greeting.test.js\` to match.

A one-line change and its test, done by a cook in a few minutes. When its pull request is ready, merge it yourself.`;

// Modèle et effort déjà posés, et `fire` pour que la cuisine le prenne tout de suite.
export const DEMO_LABELS = ["fire", "model:sonnet", "effort:low", "prio:1"];

const GATES = `#!/usr/bin/env bash\n# The project's gates: the exit code IS the verdict. Usage: gates.sh [<worktree>]\nset -euo pipefail\ncd "\${1:-\$(git rev-parse --show-toplevel)}"\n${TEST_COMMAND}\n`;
const WORKTREE_SETUP = "#!/usr/bin/env bash\n# Makes a worktree runnable (stdout: only `export` lines). Usage: worktree-setup.sh <n> <worktree>\nset -euo pipefail\n: # nothing to install\n";

const CLAUDE = `# brigade-demo
A tiny project for trying Brigade.
## Équipe multi-agents (plugin brigade)
- **Branche d'intégration** : \`${BASE}\`
- **Worktrees** : \`<parent of the repo>/brigade-demo-wt/<n>-<slug>\` — a sibling of the repo
- **Setup worktree** : \`.claude/brigade/worktree-setup.sh <n> <WT>\`
- **Gates** : \`.claude/brigade/gates.sh <WT>\`
- **Zones de fichiers** : the whole repository, one zone
- **Dev local** : tests: \`${TEST_COMMAND}\`
- **Doc vivante** : none
`;

// Le YAML en une ligne (flot) : checkout, Node 22, puis gates.sh, que la cuisine exige verdict sur une PR.
const CI = "{name: CI, on: [pull_request], jobs: {tests: {runs-on: ubuntu-latest, steps: [{uses: actions/checkout@v4}, {uses: actions/setup-node@v4, with: {node-version: 22}}, {run: .claude/brigade/gates.sh}]}}}\n";

// path → [content, executable]
export const CONTENT: Record<string, [string, boolean]> = {
  "README.md": ["# brigade-demo\n\nA tiny project the Brigade app made for you, to see a ticket cooked and merged.\n", false],
  "CLAUDE.md": [CLAUDE, false],
  "package.json": [`${JSON.stringify({ name: "brigade-demo", version: "1.0.0", private: true, type: "module", scripts: { test: "node --test" } }, null, 2)}\n`, false],
  "src/greeting.js": ["export const greeting = () => \"Hello\";\n", false],
  "test/greeting.test.js": ["import assert from \"node:assert/strict\";\nimport { test } from \"node:test\";\nimport { greeting } from \"../src/greeting.js\";\n\ntest(\"greets\", () => assert.equal(greeting(), \"Hello\"));\n", false],
  ".claude/brigade/gates.sh": [GATES, true],
  ".claude/brigade/worktree-setup.sh": [WORKTREE_SETUP, true],
  ".brigade/kitchen.json": [`${JSON.stringify({ risk: ["src/"], design: "auto" })}\n`, false],
  [MARKER]: ["created by the Brigade app\n", false],
  ".github/workflows/ci.yml": [CI, false],
};
