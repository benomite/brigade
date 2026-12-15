// A whole turn of the kitchen on GitLab: the queue read, a cook launched, a pass with its merge request and its pipeline, the supervisor with its facts. Nothing goes through `gh` for a service the project declares on GitLab (#5855).
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import { gitlabApi } from "../../src/kitchen/gitlab.ts";
import type { Gh } from "../../src/kitchen/github.ts";
import type { Kind } from "../../src/kitchen/runs.ts";
import type { Declared } from "../../src/kitchen/github.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { fakeGh, origin, sh } from "../support/fake-kitchen.ts";

type Called = { method: string; path: string };
// GitLab, as a project of `o/r` answers it: one ready ticket (#1), one in pass (#2) with its merge request (!5) and a green pipeline.
function gitlab(sha: string) {
  const called: Called[] = [];
  const issues = [
    { iid: 1, title: "Add a feature", description: "do it", state: "opened", created_at: "2026-01-01T00:00:00Z", labels: ["fire"], author: { id: 1, username: "kitchen" }, user_notes_count: 0 },
    { iid: 2, title: "Another", description: "done", state: "opened", created_at: "2026-01-02T00:00:00Z", labels: ["in-pass"], author: { id: 1, username: "kitchen" }, user_notes_count: 0 },
  ];
  const mr = { iid: 5, title: "Another", state: "opened", description: "Closes #2", source_branch: "cook/2-github", target_branch: "main", sha, merged_at: null, created_at: "2026-01-02T00:00:00Z", updated_at: "2026-01-02T00:00:00Z", has_conflicts: false, source_project_id: 7, target_project_id: 7, author: { username: "kitchen" } };
  const route = (method: string, path: string, query: URLSearchParams): unknown => {
    const rest = path.replace("/projects/o%2Fr", "");
    if (path === "/user") return { id: 1, username: "kitchen" };
    if (rest === "/members/all") return [{ id: 1, username: "kitchen", access_level: 50 }];
    if (rest === "/issues" && method === "GET") return query.get("state") === "opened" ? issues : [...issues].reverse();
    const one = /^\/issues\/(\d+)(\/.*)?$/.exec(rest);
    if (one) {
      const issue = issues.find((candidate) => candidate.iid === Number(one[1]));
      if (one[2] === "/notes") return method === "POST" ? { id: 1 } : [];
      if (one[2] === "/resource_label_events") return [];
      if (method === "PUT") return issue;
      return issue;
    }
    if (rest === "/merge_requests") return query.get("state") === "opened" || query.get("state") === "all" ? [mr] : [];
    if (rest === "/merge_requests/5") return mr;
    if (rest === "/pipelines") return [{ id: 9, status: "success", source: "push", sha, ref: "main", name: "ci", updated_at: "2026-01-02T00:00:00Z" }];
    if (rest === "/repository/branches") return method === "POST" ? {} : [];
    if (rest === "/repository/commits") return [{ id: sha, committed_date: "2026-01-02T00:00:00Z" }];
    if (rest.startsWith("/repository/commits/")) return { id: sha };
    throw new Error(`unexpected GitLab ${method} ${path}`);
  };
  const fetch = (async (url: string, init: { method?: string } = {}) => {
    const { pathname, searchParams } = new URL(url), path = pathname.replace("/api/v4", ""), method = init.method ?? "GET";
    called.push({ method, path });
    try { return new Response(JSON.stringify(route(method, path, searchParams)), { status: 200 }); } catch (error) { return new Response((error as Error).message, { status: 404 }); }
  }) as unknown as typeof globalThis.fetch;
  return { called, gl: gitlabApi({ GITLAB_TOKEN: "t" }, { fetch }) };
}

function turn(providers: Declared, gh: Gh) {
  const { root, clone, agent, seed } = origin();
  sh(seed, "checkout", "-q", "-b", "cook/2-github");
  sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-q", "--allow-empty", "-m", "work");
  sh(seed, "push", "-q", "origin", "cook/2-github");
  const sha = sh(seed, "rev-parse", "HEAD").trim();
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const launched: Array<{ kind: Kind; input: string }> = [], lines: string[] = [];
  const lab = gitlab(sha);
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh, gl: lab.gl, git: gitCli(env, clone),
    settings: () => ({ risk: [], release: "auto", design: "auto", screens: [], providers }),
    launch: (kind: Kind, cwd, _write, _calibration, input) => (launched.push({ kind, input }), { command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2, supervisorEveryMs: 0, now: () => 1_000_000, log: (line) => lines.push(line),
  });
  return { kitchen, launched, lines, ...lab, sha };
}

test("a project on GitLab for its tickets and its code: a turn reads the queue, launches the cook, the pass and the supervisor, and calls no `gh` on the project", async () => {
  const gh: Gh = async (args) => { ghCalls.push(args.join(" ")); return "[]"; };
  const ghCalls: string[] = [];
  const k = turn({ ticketStore: "gitlab", codeHost: "gitlab" }, gh);
  await k.kitchen.turn();
  const kinds = k.launched.map((one) => one.kind);
  assert.ok(kinds.includes("cook"), `${kinds.join()}\n${k.lines.join("\n")}`);
  assert.ok(kinds.includes("pass"), kinds.join());
  assert.ok(kinds.includes("supervisor"), kinds.join());
  // The cook reads its ticket and the merge requests on GitLab; the pass its ticket; the supervisor the base's pipelines and the merge requests.
  assert.match(k.launched.find((one) => one.kind === "cook")?.input ?? "", /# #1 Add a feature/);
  assert.match(k.launched.find((one) => one.kind === "pass")?.input ?? "", /# #2 Another/);
  const supervisor = k.launched.find((one) => one.kind === "supervisor")?.input ?? "";
  assert.match(supervisor, /derniers pipelines de la branche/);
  assert.match(supervisor, /!5 cook\/2-github → main/);
  assert.ok(k.called.some((one) => one.path.endsWith("/merge_requests/5") || one.path.endsWith("/pipelines")), "the pipeline and the merge request are read on GitLab");
  // `gh` is left to Brigade's own defects (its repository), never the project's.
  assert.deepEqual(ghCalls.filter((line) => !line.includes("benomite/brigade") && !line.includes("repo:benomite/brigade")), [], ghCalls.join("\n"));
});

for (const providers of [{ ticketStore: "gitlab", codeHost: "github" }, { ticketStore: "github", codeHost: "gitlab" }] as Declared[]) {
  test(`a project with its tickets on ${providers.ticketStore} and its code on ${providers.codeHost}: each service is read on its own provider, none on the other`, async () => {
    const fake = fakeGh();
    const ghCalls: string[] = [];
    const gh: Gh = async (args, input) => (ghCalls.push(args.join(" ")), fake.gh(args, input));
    fake.add("Add a feature", ["fire"]);
    const k = turn(providers, gh);
    await k.kitchen.turn();
    assert.ok(k.launched.some((one) => one.kind === "cook"), k.launched.map((one) => one.kind).join());
    if (providers.ticketStore === "gitlab") {
      assert.match(k.launched.find((one) => one.kind === "cook")?.input ?? "", /# #1 Add a feature/);
      assert.ok(k.called.some((one) => one.path.includes("/issues")), "the tickets are read on GitLab");
      assert.deepEqual(ghCalls.filter((line) => /issues|comments/.test(line) && !line.includes("benomite/brigade")), [], ghCalls.join("\n"));
    } else {
      assert.ok(k.called.some((one) => one.path.includes("/merge_requests") || one.path.includes("/pipelines")), "the deliveries are read on GitLab");
      assert.deepEqual(ghCalls.filter((line) => /pulls|actions\/|commits/.test(line) && !line.includes("benomite/brigade")), [], ghCalls.join("\n"));
    }
  });
}
