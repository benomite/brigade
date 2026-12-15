// Le dépôt de démonstration (#5589) : contre un `gh` doublure qui note ses appels et le vrai `git` pour pousser,
// vers un dépôt nu local. Les gates du contenu sont jouées pour de bon.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CONTENT, DEMO_LABELS, DEMO_TITLE } from "../../src/demo/content.ts";
import { createTheDemo, type Result, type Run } from "../../src/account/demo/demo.ts";
import { WITHOUT_POSIX } from "../helpers/posix.ts";

const ok = (stdout = ""): Result => ({ code: 0, stdout, stderr: "" });
const bad = (stderr: string): Result => ({ code: 1, stdout: "", stderr });

// Un GitHub minimal : ce qu'il y a (dépôt, ticket, PR fusionnée) et les appels notés ; `git push` n'est que noté.
function fake(state: { repo: "absent" | "empty" | "demo" | "other"; issues?: Array<{ number: number; state: string; url: string; title: string }>; merged?: boolean; fail?: (args: string[]) => Result | undefined }) {
  const calls: string[][] = [];
  const pushes: string[][] = [];
  const run: Run = async (command, args) => {
    if (command === "git") {
      if (args.includes("push")) pushes.push(args);
      return ok();
    }
    calls.push(args);
    const failed = state.fail?.(args);
    if (failed !== undefined) return failed;
    const key = args.slice(0, 2).join(" ");
    if (key === "api user") return ok("newbie\n");
    if (key === "repo view") return state.repo === "absent" ? bad("GraphQL: Could not resolve to a Repository with the name 'newbie/brigade-demo'.") : ok(JSON.stringify({ isEmpty: state.repo === "empty" }));
    if (key === "repo create") {
      state.repo = "empty";
      return ok();
    }
    if (args[0] === "api") return state.repo === "demo" ? ok() : bad("gh: Not Found (HTTP 404)");
    if (key === "issue list") return ok(JSON.stringify(state.issues ?? []));
    if (key === "pr list") return ok(JSON.stringify(state.merged === true ? [{ number: 1 }] : []));
    if (key === "issue create") return ok("https://github.com/newbie/brigade-demo/issues/1\n");
    return ok();
  };
  return { run, calls, pushes };
}
const used = (calls: string[][], ...start: string[]) => calls.filter((call) => start.every((word, index) => call[index] === word));

test("a first call creates the repository, pushes the content, sets the labels and opens one calibrated demo issue", async () => {
  const { run, calls, pushes } = fake({ repo: "absent" });
  const demo = await createTheDemo(run);
  assert.equal(demo.state, "ready");
  assert.equal(demo.state === "ready" && demo.repository, "newbie/brigade-demo");
  assert.equal(demo.state === "ready" && demo.reused, false);
  const created = used(calls, "repo", "create");
  assert.equal(created.length, 1);
  assert.deepEqual(created[0]?.slice(0, 3), ["repo", "create", "newbie/brigade-demo"]);
  assert.ok(created[0]?.includes("--private"));
  assert.equal(pushes.length, 1);
  assert.ok(pushes[0]?.includes("https://github.com/newbie/brigade-demo.git"));
  const labels = used(calls, "label", "create").map((call) => call[2]);
  const catalogue = readFileSync(join(import.meta.dirname, "..", "..", "src", "setup", "labels.tsv"), "utf8").split("\n").filter(Boolean).map((line) => line.split("\t")[0]);
  assert.deepEqual(labels, catalogue);
  const issues = used(calls, "issue", "create");
  assert.equal(issues.length, 1);
  const issue = issues[0] ?? [];
  assert.equal(issue[issue.indexOf("--title") + 1], DEMO_TITLE);
  assert.deepEqual(issue.flatMap((word, index) => (word === "--label" ? [issue[index + 1]] : [])), DEMO_LABELS);
  assert.ok(DEMO_LABELS.includes("model:sonnet") && DEMO_LABELS.includes("effort:low") && DEMO_LABELS.includes("fire"));
});

test("a second call reuses the repository and its open demo issue", async () => {
  const { run, calls, pushes } = fake({ repo: "demo", issues: [{ number: 1, state: "OPEN", url: "https://github.com/newbie/brigade-demo/issues/1", title: DEMO_TITLE }] });
  const demo = await createTheDemo(run);
  assert.equal(demo.state === "ready" && demo.reused, true);
  assert.equal(demo.state === "ready" && demo.issue.opened, false);
  assert.equal(used(calls, "repo", "create").length, 0);
  assert.equal(pushes.length, 0);
  assert.equal(used(calls, "issue", "create").length, 0);
});

test("a demo issue closed unserved is reopened; a served one is replaced by a new issue", async () => {
  const closed = [{ number: 1, state: "CLOSED", url: "u", title: DEMO_TITLE }];
  const a = fake({ repo: "demo", issues: closed });
  await createTheDemo(a.run);
  assert.equal(used(a.calls, "issue", "reopen").length, 1);
  assert.equal(used(a.calls, "issue", "create").length, 0);
  const b = fake({ repo: "demo", issues: closed, merged: true });
  const demo = await createTheDemo(b.run);
  assert.equal(used(b.calls, "issue", "reopen").length, 0);
  assert.equal(used(b.calls, "issue", "create").length, 1);
  assert.equal(demo.state === "ready" && demo.issue.opened, true);
});

test("an empty repository left by an earlier try is filled, not recreated", async () => {
  const { run, calls, pushes } = fake({ repo: "empty" });
  await createTheDemo(run);
  assert.equal(used(calls, "repo", "create").length, 0);
  assert.equal(pushes.length, 1);
});

test("failures say the cause and what to do", async () => {
  const taken = await createTheDemo(fake({ repo: "other" }).run);
  assert.ok(taken.state === "failed" && taken.cause === "name-taken" && /rename or delete/.test(taken.reason));
  const cases: Array<[string, string]> = [
    ["gh: command not found", "gh-missing"],
    ["To get started with GitHub CLI, please run:  gh auth login", "sign-in-required"],
    ["dial tcp: lookup api.github.com: no such host", "network"],
    ["HTTP 403: Resource not accessible by personal access token", "access-denied"],
  ];
  for (const [said, cause] of cases) {
    const demo = await createTheDemo(fake({ repo: "absent", fail: (args) => (args[0] === "api" && args[1] === "user" ? bad(said) : undefined) }).run);
    assert.ok(demo.state === "failed" && demo.cause === cause && demo.reason !== "", `${cause}: ${JSON.stringify(demo)}`);
  }
  const noRights = await createTheDemo(fake({ repo: "absent", fail: (args) => (args[1] === "create" && args[0] === "repo" ? bad("HTTP 403: Resource not accessible") : undefined) }).run);
  assert.ok(noRights.state === "failed" && noRights.cause === "access-denied");
});

test("a push refused for the missing workflow scope says to sign in again, and leaves no empty repository", async () => {
  const refusal = "! [remote rejected] HEAD -> main (refusing to allow an OAuth App to create or update workflow `.github/workflows/ci.yml` without `workflow` scope)";
  const state = fake({ repo: "absent" });
  const deleted: string[][] = [];
  const run: Run = async (command, args) => {
    if (command === "git" && args.includes("push")) return bad(refusal);
    if (command === "gh" && args[0] === "repo" && args[1] === "delete") deleted.push(args);
    return state.run(command, args);
  };
  const demo = await createTheDemo(run);
  assert.ok(demo.state === "failed" && demo.cause === "scope-missing" && /Sign in to GitHub/.test(demo.reason) && !/gh auth|terminal/.test(demo.reason), JSON.stringify(demo));
  assert.deepEqual(deleted, [["repo", "delete", "newbie/brigade-demo", "--yes"]]);
  // Le dépôt a pu rester (pas le droit de le supprimer) : l'essai suivant le remplit au lieu de refuser.
  const again = await createTheDemo(fake({ repo: "empty" }).run);
  assert.equal(again.state, "ready");
});

test("a token without the workflow scope fails before any repository is created, and offers the in-app sign-in", async () => {
  const state = fake({ repo: "absent" });
  const run: Run = async (command, args) => (command === "gh" && args[0] === "auth" && args[1] === "status" ? { code: 0, stdout: "github.com\n  - Token scopes: 'gist', 'read:org', 'repo'\n", stderr: "" } : state.run(command, args));
  const demo = await createTheDemo(run);
  assert.ok(demo.state === "failed" && demo.cause === "scope-missing" && demo.signIn === true && !/gh auth|terminal/.test(demo.reason), JSON.stringify(demo));
  assert.equal(used(state.calls, "repo", "create").length, 0);
  const granted: Run = async (command, args) => (command === "gh" && args[0] === "auth" ? { code: 0, stdout: "Token scopes: 'gist', 'repo', 'workflow'", stderr: "" } : fake({ repo: "absent" }).run(command, args));
  assert.equal((await createTheDemo(granted)).state, "ready");
});

test("no failure message tells to type a terminal command", async () => {
  for (const said of ["gh auth login required", "HTTP 403: Resource not accessible"]) {
    const demo = await createTheDemo(fake({ repo: "absent", fail: (args) => (args[0] === "api" && args[1] === "user" ? bad(said) : undefined) }).run);
    assert.ok(demo.state === "failed" && demo.signIn === true && !/gh auth/.test(demo.reason), JSON.stringify(demo));
  }
});

test("the demo's gates.sh runs green on the demo content", { skip: WITHOUT_POSIX }, () => {
  const folder = mkdtempSync(join(tmpdir(), "brigade-demo-gates-"));
  try {
    execFileSync("node", ["--input-type=module", "-e", `import { CONTENT } from ${JSON.stringify(new URL("../../src/demo/content.ts", import.meta.url).href)}; import { mkdirSync, writeFileSync, chmodSync } from "node:fs"; import { dirname, join } from "node:path"; for (const [p, [c, x]] of Object.entries(CONTENT)) { const f = join(${JSON.stringify(folder)}, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, c); if (x) chmodSync(f, 0o755); }`]);
    const out = execFileSync(join(folder, ".claude", "brigade", "gates.sh"), [folder], { encoding: "utf8", env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
    assert.match(out, /(# )?pass 1\b/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("the demo content is what init.sh writes, and the demo needs nothing of the setup session", () => {
  assert.match(CONTENT["CLAUDE.md"]?.[0] ?? "", /^## Équipe multi-agents/m);
  const kitchen = JSON.parse(CONTENT[".brigade/kitchen.json"]?.[0] ?? "{}");
  assert.equal(kitchen.design, "auto");
  assert.deepEqual(kitchen.risk, ["src/"]);
  for (const file of ["account/demo/demo.ts", "demo/content.ts"]) assert.doesNotMatch(readFileSync(join(import.meta.dirname, "..", "..", "src", file), "utf8"), /^import .*setup\/setup/m);
});
