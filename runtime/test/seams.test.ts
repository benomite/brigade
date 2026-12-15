// gates: compte runtime/src/ app/src/
// Brigade runs on two replaceable services (#5736): the ticket store (`ticket-store/`) and the code host (`code-host/`), in the
// runtime and in the app. GitHub is called from those four folders only: any other file that names a GitHub issue, label, pull request, run
// or check call fails here, with the rule. `docs/seams.md` lists the gestures of each interface.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { test } from "node:test";

const RULES = [
  { seam: "ticket-store", what: "an issue, a label or the issues GraphQL", shell: /\bgh (?:issue|label) (?:view|list|create|edit|close|reopen|comment|delete)\b|\bglab api\b[^\n]*(?:\$LABELS\b|\/labels\b|\/issues\b)/, pattern: /(?:\[|\bgh\()\s*"(?:issue|label)"\s*,\s*"(?:view|list|create|edit|close|reopen|comment|delete)"|"api"\s*,\s*"graphql"|repos\/\$\{[^}]+\}\/(?:issues|labels)\b|\/search\/issues/ },
  { seam: "code-host", what: "a pull request, a run or a check", shell: /\bgh (?:pr|run) (?:view|list|create|edit|close|reopen|merge|cancel|rerun|watch|checks|diff)\b|\bglab api\b[^\n]*(?:\$MRS\b|\/merge_requests\b|\/pipelines\b)/, pattern: /(?:\[|\bgh\()\s*"(?:pr|run)"\s*,\s*"(?:view|list|create|edit|close|reopen|merge|cancel|rerun|watch|checks|diff)"|repos\/\$\{[^}]+\}\/(?:pulls|actions|git\/refs)\b|\/commits\/[^`"]*\/(?:check-runs|status)\b/ },
];
// Files that still call GitHub themselves, to move behind a seam: the list only shrinks (a file that no longer matches must leave it).
// app/src/setup/init.sh (GitHub) and init-gitlab.sh (gitlab.com) are shell scripts run before any Brigade process exists (they create the labels and open the setup request): they cannot call a TypeScript seam.
const LEGACY: string[] = ["ticket-store:app/src/setup/init.sh", "code-host:app/src/setup/init.sh", "ticket-store:app/src/setup/init-gitlab.sh", "code-host:app/src/setup/init-gitlab.sh"];

const comment = /^\s*(?:\/\/|\/\*|\*|#)/;
function sources(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true }).filter((one) => one.isFile() && /\.(?:ts|js|mjs|sh)$/.test(one.name)).map((one) => join(one.parentPath, one.name));
}

// The rule each file breaks, with its line; the files are named from `root`.
export function breaches(root: string, zones: string[], legacy: readonly string[] = []): string[] {
  const found: string[] = [];
  for (const file of zones.flatMap((zone) => sources(join(root, zone, "src")))) {
    const name = relative(root, file).split(sep).join("/");
    const lines = readFileSync(file, "utf8").split("\n");
    for (const rule of RULES) {
      if (name.split("/").includes(rule.seam) || legacy.includes(`${rule.seam}:${name}`)) continue;
      const at = lines.findIndex((line) => !comment.test(line) && (rule.pattern.test(line) || (file.endsWith(".sh") && rule.shell.test(line))));
      if (at >= 0) found.push(`the ${rule.seam} is the one place that calls GitHub for ${rule.what}: ${name}:${at + 1} — make it a gesture of ${rule.seam}/ and call that (docs/seams.md)`);
    }
  }
  return found;
}

const ZONES = ["runtime", "app"];
test("no file outside the ticket store and the code host calls GitHub for an issue, a label, a pull request, a run or a check", () => {
  const root = join(import.meta.dirname, "../..");
  assert.deepEqual(breaches(root, ZONES, LEGACY), []);
  const all = breaches(root, ZONES);
  for (const entry of LEGACY) assert.ok(all.some((one) => one.startsWith(`the ${entry.split(":")[0]} `) && one.includes(`: ${entry.split(":")[1]}:`)), `${entry} no longer calls GitHub: remove it from LEGACY`);
});

test("a new file outside the seams that calls GitHub fails, naming the rule; the same call inside a seam passes", () => {
  const dir = mkdtempSync(join(tmpdir(), "seams-"));
  for (const [path, text] of [
    ["runtime/src/ticket-store/github.ts", 'await gh(["issue", "list"]);\n'],
    ["runtime/src/code-host/github.ts", 'await gh(["pr", "merge"]);\nawait read(`/repos/${repo}/commits/${sha}/check-runs`);\n'],
    ["runtime/src/new-feature.ts", '// gh pr view is only a comment here\nawait gh(["issue", "comment", "1"]);\n'],
    ["app/src/other.ts", 'await gh(["run", "view"]);\nawait read(`/repos/${repository}/issues/${n}/labels`);\n'],
    ["app/src/setup/gitlab.sh", 'glab api -X POST "$LABELS" -f name=x\nglab api "$MRS?state=opened"\n'],
    ["app/src/setup/script.sh", 'gh label create x\n# gh pr list is a comment\ngh pr create --base main\n'],
    ["app/src/clean.ts", 'await gh(["api", "user"]);\n'],
  ] as const) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  const rule = (one: string) => one.replace(/ — make it a gesture of (?:ticket-store|code-host)\/ and call that \(docs\/seams\.md\)$/, "");
  assert.deepEqual(breaches(dir, ZONES).map(rule).sort(), [
    "the code-host is the one place that calls GitHub for a pull request, a run or a check: app/src/other.ts:1",
    "the code-host is the one place that calls GitHub for a pull request, a run or a check: app/src/setup/gitlab.sh:2",
    "the code-host is the one place that calls GitHub for a pull request, a run or a check: app/src/setup/script.sh:3",
    "the ticket-store is the one place that calls GitHub for an issue, a label or the issues GraphQL: app/src/other.ts:2",
    "the ticket-store is the one place that calls GitHub for an issue, a label or the issues GraphQL: app/src/setup/gitlab.sh:1",
    "the ticket-store is the one place that calls GitHub for an issue, a label or the issues GraphQL: app/src/setup/script.sh:1",
    "the ticket-store is the one place that calls GitHub for an issue, a label or the issues GraphQL: runtime/src/new-feature.ts:2",
  ]);
  assert.equal(breaches(dir, ZONES, ["ticket-store:runtime/src/new-feature.ts"]).length, 6);
});
