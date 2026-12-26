// The folders have limits (#5509): the view (app/src/vue/), the main process (the rest of app/src), the runtime (runtime/src) and
// the one place they share, runtime/src/shared/ (types included). An import that crosses a limit fails here, and says where the code lives.
//   - main and view reach the runtime only through runtime/src/shared/;
//   - the runtime never imports the app;
//   - shared imports nothing but shared (and Node): the phone and the station both carry it.
// View and main still read each other in the files listed below, as they did before the limits: the lists only shrink. A new import
// of one file from the other fails; move the code it needs to runtime/src/shared/ instead of adding it to a list.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, normalize, relative, sep } from "node:path";
import { describe, test } from "node:test";

const ROOT = join(import.meta.dirname, "../..");

type Zone = "view" | "main" | "runtime" | "shared";

const toPosix = (path: string) => path.split(sep).join("/");
const filesUnder = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? (name === "node_modules" ? [] : filesUnder(path)) : [path];
  });

export const zoneOf = (path: string): Zone | null =>
  path.startsWith("app/src/vue/") ? "view"
    : path.startsWith("app/src/") ? "main"
    : path.startsWith("runtime/src/shared/") ? "shared"
    : path.startsWith("runtime/src/") ? "runtime"
    : null;

// Files of the view that the main process reads, and files of the main process that the view reads (paths under app/src/): the
// crossings that were there when the limits were set.
const MAIN_READS_THE_VIEW = new Set([
  "vue/addition-project/installation-of-repository.js",
  "vue/bridge.d.ts",
  "vue/card-project/card-project-folder.ts",
  "vue/cards-assigned/cards-assigned.ts",
  "vue/know-how/know-how-github.ts",
  "vue/lexicon.js",
  "vue/served/freshness.ts",
  "vue/stations-quota/quota-read.ts",
  "vue/wait/input.ts",
  "vue/wait/wait-github.ts",
]);
const VIEW_READS_THE_MAIN = new Set([
  "actions-github.ts",
  "awaiting.ts",
  "bar.ts",
  "account/board/client.ts",
  "board/epic-groups.ts",
  "board/kitchen-board.ts",
  "box.ts",
  "caps-duration.ts",
  "card-actions.ts",
  "card-conversations.ts",
  "card-todo.ts",
  "code-host/github.ts",
  "colors.ts",
  "account/connection-github.ts",
  "account/connection-gitlab.ts",
  "delay.ts",
  "design-review/answer-design.ts",
  "design-review/read-review.ts",
  "details-github.ts",
  "facts.ts",
  "first-launch.ts",
  "home.ts",
  "priority.ts",
  "account/projects/github.ts",
  "projects/projects.ts",
  "projects/request.ts",
  "question.ts",
  "read-only.ts",
  "removal.ts",
  "settings-of-the-station.ts",
  "shared-list/migration.ts",
  "stations/stations.ts",
  "tabs.ts",
  "terminals.ts",
  "ticket-store/provider.ts",
  "update/opinion.ts",
  "update/state.ts",
]);

// What a source imports by a relative path (`from "…"`, `import("…")`, a JSDoc `import("…")`), and what it loads of the runtime
// folder with `ofRuntime("shared", "projects.ts")`, as paths under the repository.
export const importsOf = (file: string, source: string): string[] => [
  ...[...source.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'](\.{1,2}\/[^"'\n]+)["']/g)].map(([, specifier]) => normalize(join(dirname(file), specifier as string))),
  ...[...source.matchAll(/ofRuntime(?:<[^>]*>)?\(((?:\s*"[^"]*"\s*,?)+)\)/g)].map(([, args]) =>
    join("runtime/src", ...[...(args as string).matchAll(/"([^"]*)"/g)].map(([, part]) => part as string)),
  ),
].map(toPosix);

// The problem of one import, in words that say where the code should live; null when it stays within the limits.
export const problemOf = (file: string, target: string): string | null => {
  const from = zoneOf(file);
  const to = zoneOf(target);
  if (from === null || to === null || from === to) return null;
  const named = `${file} imports ${target}`;
  if (from === "runtime" && to === "shared") return null;
  if ((from === "main" || from === "view") && to === "shared") return null;
  if (from === "shared") return `${named}: runtime/src/shared/ imports nothing outside itself. Move ${target} to runtime/src/shared/ too, or keep the shared code free of it.`;
  if (to === "runtime") return `${named}: the app reaches the runtime only through runtime/src/shared/. Move the code both need (types included) to runtime/src/shared/ and import it from there.`;
  if (to === "main" && from === "runtime") return `${named}: the runtime never imports the app. The code both need belongs in runtime/src/shared/.`;
  if (to === "view" && from === "runtime") return `${named}: the runtime never imports the view. The code both need belongs in runtime/src/shared/.`;
  if (from === "view" && to === "main" && !VIEW_READS_THE_MAIN.has(target.slice("app/src/".length))) return `${named}: the view does not import the main process. The code both need (types included) belongs in runtime/src/shared/.`;
  if (from === "main" && to === "view" && !MAIN_READS_THE_VIEW.has(target.slice("app/src/".length))) return `${named}: the main process does not import the view. The code both need belongs in runtime/src/shared/.`;
  return null;
};

describe("les dossiers ont des limites (#5509)", () => {
  test("a forbidden import fails, with a message that says where the code should live", () => {
    const shared = problemOf("app/src/box.ts", "runtime/src/kitchen/decide.ts");
    assert.match(shared ?? "", /app\/src\/box\.ts imports runtime\/src\/kitchen\/decide\.ts: .*Move the code both need \(types included\) to runtime\/src\/shared\//);
    assert.match(problemOf("app/src/vue/vue.js", "runtime/src/restart-check.ts") ?? "", /runtime\/src\/shared\//);
    assert.match(problemOf("runtime/src/kitchen/main.ts", "app/src/box.ts") ?? "", /the runtime never imports the app.*runtime\/src\/shared\//);
    assert.match(problemOf("runtime/src/shared/projects.ts", "runtime/src/epics/epic-places.ts") ?? "", /imports nothing outside itself/);
    assert.match(problemOf("app/src/vue/vue.js", "app/src/new-thing.ts") ?? "", /view does not import the main process.*runtime\/src\/shared\//);
    assert.match(problemOf("app/src/box.ts", "app/src/vue/new-thing.js") ?? "", /main process does not import the view/);
  });

  test("the imports within a folder, and through shared, are allowed", () => {
    assert.equal(problemOf("app/src/box.ts", "runtime/src/shared/labels.ts"), null);
    assert.equal(problemOf("app/src/vue/bridge.d.ts", "runtime/src/shared/design/review-file.ts"), null);
    assert.equal(problemOf("runtime/src/kitchen/decide.ts", "runtime/src/shared/labels.ts"), null);
    assert.equal(problemOf("runtime/src/shared/design/decisions.ts", "runtime/src/shared/design/review-file.ts"), null);
    assert.equal(problemOf("app/src/vue/vue.js", "app/src/facts.ts"), null);
    assert.equal(problemOf("app/src/main.ts", "app/src/vue/lexicon.js"), null);
  });

  test("the imports of a source are read, the runtime loads included", () => {
    assert.deepEqual(importsOf("app/src/main.ts", `import { x } from "../../runtime/src/kitchen/projects.ts";`), ["runtime/src/kitchen/projects.ts"]);
    assert.deepEqual(importsOf("app/src/main.ts", `await ofRuntime<typeof import("../../runtime/src/shared/projects.ts")>("kitchen", "projects.ts");`), [
      "runtime/src/shared/projects.ts",
      "runtime/src/kitchen/projects.ts",
    ]);
    assert.match(problemOf("app/src/main.ts", "runtime/src/kitchen/projects.ts") ?? "", /runtime\/src\/shared\//);
  });

  test("no import of app/src or runtime/src crosses a limit", () => {
    const found = ["app/src", "runtime/src"].flatMap((dir) =>
      filesUnder(join(ROOT, dir))
        .filter((path) => /\.(?:ts|js|mjs|cjs)$/.test(path))
        .flatMap((path) => {
          const file = toPosix(relative(ROOT, path));
          return importsOf(file, readFileSync(path, "utf8")).flatMap((target) => problemOf(file, target) ?? []);
        }),
    );
    assert.deepEqual(found, []);
  });

  test("the files listed as read across the view and the main process still exist and are still read", () => {
    const read = new Set<string>();
    for (const path of filesUnder(join(ROOT, "app/src")).filter((one) => /\.(?:ts|js|mjs|cjs)$/.test(one))) {
      const file = toPosix(relative(ROOT, path));
      for (const target of importsOf(file, readFileSync(path, "utf8"))) if (zoneOf(file) !== zoneOf(target) && zoneOf(target) !== null) read.add(target.slice("app/src/".length));
    }
    const stale = [...MAIN_READS_THE_VIEW, ...VIEW_READS_THE_MAIN].filter((name) => !read.has(name));
    assert.deepEqual(stale, [], "these files are no longer read across: remove them from the lists");
  });
});
