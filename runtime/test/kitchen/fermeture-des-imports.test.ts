// Every file under runtime/src is reachable from kitchen/main.ts or from what the package launches (an ExecStart of its systemd units, the installer's Max connection) (#4712): what neither loads is dead.
// A file is reached by an import, by `new URL("./x.ts", import.meta.url)` (hooks the sandbox launches) or by a quoted sibling name ("x.ts").
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";

const SRC = resolve(import.meta.dirname, "../../src");
const UNITES = resolve(import.meta.dirname, "../../paquet/systemd");
const INSTALLATEUR = resolve(import.meta.dirname, "../../deploy/installer-station.sh");

// The programs the units launch, beside the kitchen: `ExecStart=<node> src/<file>.ts`.
// Modules of epics #5213, #5759 and #5761 landed before the kitchen loads them: each leaves this list in the ticket that wires it in, and the list stays empty outside the epics.
const EN_ATTENTE_DU_CABLAGE = ["launch/ticket-git.ts", "repositories/ticket-fetch.ts", "repositories/ticket-repo.ts", "engine/codex/codex.ts", "engine/codex/credential.ts", "engine/codex/launch.ts", "code-host/gitlab/gitlab.ts", "code-host/gitlab/checks.ts", "code-host/gitlab/ci.ts", "shared/tools-declaration.ts"]; // the GitLab ones: its code host, not wired into `ADAPTERS` yet (epic #5759); tools-declaration: the app reads it in #5949 (epic #5795)

function racinesDesUnites(): string[] {
  return readdirSync(UNITES)
    .filter((unite) => unite.endsWith(".service"))
    .flatMap((unite) => [...readFileSync(join(UNITES, unite), "utf8").matchAll(/^ExecStart=\S+\s+(src\/\S+\.ts)/gm)].map((m) => resolve(SRC, "..", m[1] as string)));
}

// The step installer-station.sh runs from the package, under Linux: `CONNEXION="$LIB/runtime/src/<file>.ts"`.
function racinesDeLInstallateur(): string[] {
  return [...readFileSync(INSTALLATEUR, "utf8").matchAll(/\$LIB\/runtime\/(src\/\S+\.ts)/g)].map((m) => resolve(SRC, "..", m[1] as string));
}

// What the app imports from runtime/src/shared (the code both share) lives for the app, not for the kitchen.
function racinesDeLApp(): string[] {
  const APP = resolve(SRC, "../../app/src");
  return filesUnder(APP).filter((file) => file.endsWith(".ts") || file.endsWith(".js")).flatMap((file) => [...readFileSync(file, "utf8").matchAll(/from\s+["'](?:\.\.\/)+runtime\/src\/(shared\/[^"']+\.ts)["']/g)].map((m) => join(SRC, m[1] as string)));
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? filesUnder(join(dir, entry.name)) : [join(dir, entry.name)]));
}

// What the providers' registries name (`code-host/registry.ts` for the two services, `engine/engines.ts` for the engines): an adapter `<service>/<provider>/x.ts` is reached once a project can declare its provider, even if no project uses it yet (#5812).
function racinesDesAdaptateurs(): string[] {
  return ["code-host/registry.ts", "engine/engines.ts"].flatMap((registre) => {
    const file = join(SRC, registre);
    return [...readFileSync(file, "utf8").matchAll(/(?:from\s+|import\s*\(\s*)["'](\.\.?\/(?:\.\.\/)?[\w-]*\/?[\w-]+\/[\w.-]+\.ts)["']/g)].map((m) => resolve(dirname(file), m[1] as string)).filter((target) => /\/(ticket-store|code-host|engine)\/[\w-]+\/[\w.-]+\.ts$/.test(target.replaceAll("\\", "/")));
  });
}

function closureOf(entry: string): Set<string> {
  const seen = new Set<string>();
  const todo = [entry];
  while (todo.length) {
    const file = todo.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    // A file the code names by `new URL("./x.md", import.meta.url)` (the second's role) is loaded, and holds no import.
    if (!file.endsWith(".ts")) continue;
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/(?:from|import|new URL)\s*\(?\s*["'](\.[^"']+)["']|["']([\w.-]+\.ts)["']/g)) {
      const target = resolve(dirname(file), (m[1] ?? m[2]) as string);
      if (existsSync(target)) todo.push(target);
    }
  }
  return seen;
}

test("every file under runtime/src is in the import closure of kitchen/main.ts or of what the package launches (#4712)", () => {
  const roots = [join(SRC, "kitchen/main.ts"), ...racinesDesUnites(), ...racinesDeLInstallateur(), ...racinesDeLApp(), ...racinesDesAdaptateurs()];
  assert.ok(roots.length >= 5, "the kitchen, the three programs the units launch and the installer's Max connection");
  assert.ok(roots.every((root) => existsSync(root)), "every ExecStart names a file of runtime/src");
  assert.ok(racinesDesAdaptateurs().length >= 3, "the registries name the GitHub adapters and Claude's");
  const reached = new Set(roots.flatMap((root) => [...closureOf(root)]));
  const orphans = filesUnder(SRC).filter((file) => !reached.has(file)).map((file) => file.slice(SRC.length + 1)).filter((file) => !EN_ATTENTE_DU_CABLAGE.includes(file));
  assert.deepEqual(orphans, [], "files nothing in the kitchen loads: delete them, with their tests and docs");
});
