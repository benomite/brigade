// gates: compte runtime/src/ app/src/
// Brigade runs on two replaceable services (#5736): the ticket store (`ticket-store/`) and the code host (`code-host/`), in the
// runtime and in the app. GitHub is called from those four folders only: any other file that names a GitHub issue, label, pull request, run
// or check call fails here, with the rule. `docs/seams.md` lists the gestures of each interface.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { test } from "node:test";

// Each rule: the seam folders that may call GitHub for it, what it is, and how a call reads in code (`pattern`), in a shell script (`shell`)
// and in an agent's instructions (`words`, the command a person or an agent would be told to type).
const ISSUE_VERBS = "view|list|create|edit|close|reopen|comment|delete";
const PR_VERBS = "view|list|create|edit|close|reopen|merge|cancel|rerun|watch|checks|diff";
const RULES = [
  { seam: "ticket-store", also: [] as string[], what: "an issue, a label or the issues GraphQL", shell: new RegExp(`\\bgh (?:issue|label) (?:${ISSUE_VERBS})\\b`), words: new RegExp(`\\bgh (?:issue|label)\\b`), pattern: new RegExp(`(?:\\[|\\bgh\\()\\s*"(?:issue|label)"\\s*,\\s*"(?:${ISSUE_VERBS})"|"api"\\s*,\\s*"graphql"|repos\\/\\$\\{[^}]+\\}\\/(?:issues|labels)\\b|\\/search\\/issues(?![^\\n]*is:pr)`) },
  { seam: "code-host", also: [], what: "a pull request, a run, a check or a file of the repository", shell: new RegExp(`\\bgh (?:pr|run) (?:${PR_VERBS})\\b`), words: /\bgh (?:pr|run)\b/, pattern: new RegExp(`(?:\\[|\\bgh\\()\\s*"(?:pr|run)"\\s*,\\s*"(?:${PR_VERBS})"|repos\\/\\$\\{[^}]+\\}\\/(?:pulls|actions|git\\/refs|contents)\\b|\\/commits\\/[^\`"]*\\/(?:check-runs|status)\\b|repos\\/\\$\\{[^}]+\\}\\/contents`) },
  // The account: who the app signs in as, the repositories of that user, what is kept in their gists, the repository as a whole (clone, create, view).
  { seam: "account", also: ["ticket-store", "code-host"], what: "the sign-in, the user's repositories or gists", shell: /\bgh (?:auth|repo|gist) \w/, words: /\bgh (?:auth|repo|gist|api)\b/, pattern: /(?:\[|\bgh\()\s*"(?:auth|repo|gist)"\s*,\s*"(?:login|token|status|setup-git|view|clone|create|delete|list)"|\[\s*"api"\s*,|\/user\/repos|\/gists\b|github\.com\/login/ },
];
// The update feed apart (the app's own releases): the one thing outside the seams that may name GitHub's API host.
const FEED = ["update", "mise-a-jour"];
// Files that still call GitHub themselves, to move behind a seam: the list only shrinks (a file that no longer matches must leave it).
const LEGACY: string[] = [];

// GitLab is held to the same two seams: its API host and its transport (`runtime/src/kitchen/gitlab.ts`) are named by the adapters only (and by the transport and by the wiring that hands it to them).
const GITLAB = /gitlab\.com\/api|\/api\/v4\b|from\s+"[^"]*\/gitlab\.ts"/;
const GITLAB_APART = ["runtime/src/kitchen/gitlab.ts", "runtime/src/kitchen/github.ts"];

const comment = /^\s*(?:\/\/|\/\*|\*|#)/;
// `claude auth login` is the engine's sign-in, not the account's.
const ENGINE = /\bclaude\b/i;
const MARKDOWN = /\.md$/;
function sources(dir: string): string[] {
  try { return readdirSync(dir, { recursive: true, withFileTypes: true }).filter((one) => one.isFile() && /\.(?:ts|js|mjs|sh|md)$/.test(one.name)).map((one) => join(one.parentPath, one.name)); } catch { return []; }
}

// The rule each file breaks, with its line; the files are named from `root`. An instruction file (`.md`: the agents, the commands, the
// instructions of the app's sessions) is held to the same rules as the code: an agent is told the kitchen's gestures, never a `gh` command.
export function breaches(root: string, zones: string[], legacy: readonly string[] = []): string[] {
  const found: string[] = [];
  const places = [...zones.map((zone) => join(root, zone, "src")), join(root, "agents"), join(root, "commands")];
  for (const file of places.flatMap(sources)) {
    const name = relative(root, file).split(sep).join("/");
    const lines = readFileSync(file, "utf8").split("\n");
    const instruction = MARKDOWN.test(file);
    for (const rule of RULES) {
      if (name.split("/").some((part) => part === rule.seam || rule.also.includes(part)) || legacy.includes(`${rule.seam}:${name}`)) continue;
      const at = lines.findIndex((line) => (instruction ? rule.words.test(line) : !comment.test(line) && !ENGINE.test(line) && (rule.pattern.test(line) || (file.endsWith(".sh") && rule.shell.test(line)))));
      if (at >= 0) found.push(`the ${rule.seam} is the one place that calls GitHub for ${rule.what}: ${name}:${at + 1} — make it a gesture of ${rule.seam}/ and call that (docs/seams.md)`);
    }
    if (!instruction && !GITLAB_APART.includes(name) && !name.split("/").some((part) => ["account", "ticket-store", "code-host"].includes(part))) {
      const at = lines.findIndex((line) => !comment.test(line) && GITLAB.test(line));
      if (at >= 0) found.push(`the ticket-store and the code-host are the only places that call GitLab (its API, its transport): ${name}:${at + 1} — make it a gesture of ticket-store/ or code-host/ and call that (docs/seams.md)`);
    }
    // The feed apart, GitHub's own API host is named nowhere else.
    if (!name.split("/").some((part) => FEED.includes(part) || ["account", "ticket-store", "code-host"].includes(part)) && !instruction) {
      const at = lines.findIndex((line) => !comment.test(line) && /api\.github\.com/.test(line));
      if (at >= 0 && !legacy.includes(`feed:${name}`)) found.push(`the account is the one place that calls GitHub for its API host (the update feed apart): ${name}:${at + 1} — make it a gesture of account/ and call that (docs/seams.md)`);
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

test("a new file or instruction outside the seams that calls GitHub fails, naming the rule; the same call inside a seam passes", () => {
  const dir = mkdtempSync(join(tmpdir(), "seams-"));
  for (const [path, text] of [
    ["runtime/src/ticket-store/github/github.ts", 'await gh(["issue", "list"]);\n'],
    ["runtime/src/code-host/github/github.ts", 'await gh(["pr", "merge"]);\nawait read(`/commits/${sha}/check-runs`);\nawait read(`/repos/${repo}/contents/${path}`);\nawait gh(["auth", "token"]);\n'],
    ["app/src/account/sign-in.ts", 'await gh(["auth", "login"]);\nawait read("/user/repos");\nconst api = "https://api.github.com";\n'],
    ["app/src/update/feed.ts", 'const api = "https://api.github.com";\n'],
    ["runtime/src/new-feature.ts", '// gh pr view is only a comment here\nawait gh(["issue", "comment", "1"]);\n'],
    ["app/src/other.ts", 'await gh(["run", "view"]);\nawait read(`/repos/${repository}/issues/${n}/labels`);\nawait read(`/repos/${repository}/contents/${path}`);\n'],
    ["app/src/signs.ts", 'execFile(gh, ["api", "user"]);\nawait read("/gists?per_page=1");\n'],
    ["app/src/host.ts", 'const api = "https://api.github.com";\n'],
    ["app/src/setup/script.sh", 'gh label create x\n# gh pr list is a comment\ngh pr create --base main\ngh auth status\n'],
    ["app/src/engine.ts", 'spawn(claude, ["auth", "login"]);\n'],
    ["app/src/clean.ts", 'await run(["status"]);\n'],
    ["app/src/second/role.md", "Run `gh issue create --title x` to file it.\n"],
    ["app/src/second/card/role.md", "Read the card with `<the gestures command> ticket read <n>`.\n"],
    ["agents/kitchen/cook.md", "Open the delivery with `gh pr create`, then `gh run watch`.\n"],
    ["commands/ticket.md", "Find the repository: `gh repo view`.\n"],
    ["commands/start.md", "The newest app release: `gh release list --repo benomite/brigade`.\n"],
  ] as const) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  const rule = (one: string) => one.replace(/ — make it a gesture of (?:ticket-store|code-host|account)\/ and call that \(docs\/seams\.md\)$/, "");
  assert.deepEqual(breaches(dir, ZONES).map(rule).sort(), [
    "the account is the one place that calls GitHub for its API host (the update feed apart): app/src/host.ts:1",
    "the account is the one place that calls GitHub for the sign-in, the user's repositories or gists: agents/kitchen/cook.md:1".replace("agents/kitchen/cook.md:1", "commands/ticket.md:1"),
    "the account is the one place that calls GitHub for the sign-in, the user's repositories or gists: app/src/setup/script.sh:4",
    "the account is the one place that calls GitHub for the sign-in, the user's repositories or gists: app/src/signs.ts:1",
    "the code-host is the one place that calls GitHub for a pull request, a run, a check or a file of the repository: agents/kitchen/cook.md:1",
    "the code-host is the one place that calls GitHub for a pull request, a run, a check or a file of the repository: app/src/other.ts:1",
    "the code-host is the one place that calls GitHub for a pull request, a run, a check or a file of the repository: app/src/setup/script.sh:3",
    "the ticket-store is the one place that calls GitHub for an issue, a label or the issues GraphQL: app/src/other.ts:2",
    "the ticket-store is the one place that calls GitHub for an issue, a label or the issues GraphQL: app/src/second/role.md:1",
    "the ticket-store is the one place that calls GitHub for an issue, a label or the issues GraphQL: app/src/setup/script.sh:1",
    "the ticket-store is the one place that calls GitHub for an issue, a label or the issues GraphQL: runtime/src/new-feature.ts:2",
  ].sort());
  assert.equal(breaches(dir, ZONES, ["ticket-store:runtime/src/new-feature.ts"]).length, 10);
});

test("the rule that fails is named with its place: an agent's instruction is held to the same rules as the code", () => {
  const dir = mkdtempSync(join(tmpdir(), "seams-"));
  mkdirSync(join(dir, "agents"), { recursive: true });
  writeFileSync(join(dir, "agents", "cook.md"), "Comment with `gh issue comment 5`.\n");
  assert.deepEqual(breaches(dir, ZONES), ["the ticket-store is the one place that calls GitHub for an issue, a label or the issues GraphQL: agents/cook.md:1 — make it a gesture of ticket-store/ and call that (docs/seams.md)"]);
});

test("a file outside the seams that calls the GitLab API or imports its transport fails; the adapters, the transport and its wiring pass", () => {
  const dir = mkdtempSync(join(tmpdir(), "seams-"));
  for (const [path, text] of [
    ["runtime/src/ticket-store/gitlab/gitlab.ts", 'import type { Gl } from "../kitchen/gitlab.ts";\n'],
    ["runtime/src/code-host/gitlab/gitlab.ts", 'await gl.call({ path: "/projects/x/merge_requests" });\n'],
    ["runtime/src/kitchen/gitlab.ts", 'export const GITLAB_API = "https://gitlab.com/api/v4";\n'],
    ["runtime/src/kitchen/github.ts", 'import { gitlabApi } from "./gitlab.ts";\n'],
    ["runtime/src/new-feature.ts", '// https://gitlab.com/api/v4 in a comment\nconst api = "https://gitlab.com/api/v4/projects";\n'],
    ["app/src/other.ts", 'import { gitlabApi } from "../../runtime/src/kitchen/gitlab.ts";\n'],
    ["app/src/clean.ts", 'const site = "https://gitlab.com/group/project";\n'],
  ] as const) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  const rule = (one: string) => one.replace(/ — make it a gesture of .*$/, "");
  assert.deepEqual(breaches(dir, ZONES).map(rule).sort(), [
    "the ticket-store and the code-host are the only places that call GitLab (its API, its transport): app/src/other.ts:1",
    "the ticket-store and the code-host are the only places that call GitLab (its API, its transport): runtime/src/new-feature.ts:2",
  ]);
});
