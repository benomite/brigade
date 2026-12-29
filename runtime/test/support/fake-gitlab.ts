// A code host as its REST API shows it, kept in memory: the tickets, merge requests, pipelines, jobs and traces of ONE GitLab project, over a real
// bare git origin. Brigade's code (the adapters, the kitchen) is not faked: the transport's `fetch` is. The host's own work is done here: a push
// starts a pipeline, which runs the project's CI (`ci`, given the files of the pushed commit) and ends with its verdict and its job's trace; a merge
// moves the target branch, closes the tickets the merge request names, and deletes its source branch.
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gitlabApi } from "../../src/code-host/gitlab/api.ts";

export type CiVerdict = { ok: boolean; trace: string };
// What the project's CI says of a commit: `read` gives a file of that commit (null when it has none).
export type Ci = (read: (path: string) => string | null) => CiVerdict;
type Issue = { iid: number; title: string; description: string; state: "opened" | "closed"; labels: string[]; created_at: string; updated_at: string; author: { id: number; username: string }; notes: Array<{ id: number; body: string; system: boolean; author: { id: number; username: string }; created_at: string }> };
type Mr = { iid: number; title: string; state: "opened" | "merged" | "closed"; description: string; source_branch: string; target_branch: string; merged_at: string | null; created_at: string; updated_at: string };
type Pipeline = { id: number; status: "success" | "failed"; source: string; ref: string; sha: string; updated_at: string; trace: string };

export const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, "-c", "user.email=s@s", "-c", "user.name=s", ...args], { stdio: "pipe" }).toString();

// A bare origin whose `main` holds the folder `project`, and a clone of it for the kitchen. The files listed in `executable` keep their mode.
export function projectOrigin(project: string, executable: string[]) {
  const root = mkdtempSync(join(tmpdir(), "demo-"));
  const bare = join(root, "origin.git"), seed = join(root, "seed"), clone = join(root, "clone");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", bare]);
  execFileSync("git", ["clone", "-q", bare, seed], { stdio: "pipe" });
  cpSync(project, seed, { recursive: true });
  git(seed, "add", "-A");
  for (const file of executable) { chmodSync(join(seed, file), 0o755); git(seed, "update-index", "--chmod=+x", file); }
  git(seed, "commit", "-qm", "the project");
  git(seed, "push", "-q", "origin", "HEAD:main");
  execFileSync("git", ["clone", "-q", bare, clone], { stdio: "pipe" });
  return { root, bare, clone };
}

export function fakeGitlab(options: { project: string; bare: string; ci: Ci; kitchen?: string }) {
  const { project, bare } = options;
  const issues: Issue[] = [], mrs: Mr[] = [], pipelines: Pipeline[] = [], labels = new Set<string>(), called: string[] = [];
  const members = [{ id: 1, username: "chef", access_level: 50 }, { id: 2, username: options.kitchen ?? "kitchen", access_level: 30 }];
  let clock = Date.parse("2026-12-01T10:00:00Z"), note = 0;
  const tick = () => new Date((clock += 60_000)).toISOString();
  const tip = (branch: string) => { try { return git(bare, "rev-parse", `refs/heads/${branch}`).trim(); } catch { return null; } };
  const branches = () => git(bare, "for-each-ref", "--format=%(refname:short)", "refs/heads/").split("\n").filter(Boolean);
  const show = (sha: string) => (path: string) => { try { return git(bare, "show", `${sha}:${path}`); } catch { return null; } };

  // The host starts the project's CI on a pushed commit, once; it ends at once with the project's own verdict.
  const pipelineOf = (sha: string): Pipeline | undefined => {
    const known = pipelines.find((one) => one.sha === sha);
    if (known !== undefined) return known;
    const ref = branches().find((branch) => tip(branch) === sha);
    if (ref === undefined || show(sha)(".gitlab-ci.yml") === null) return undefined;
    const verdict = options.ci(show(sha));
    const created: Pipeline = { id: pipelines.length + 1, status: verdict.ok ? "success" : "failed", source: "push", ref, sha, updated_at: tick(), trace: verdict.trace };
    pipelines.push(created);
    return created;
  };
  const forBranch = (ref: string) => { const sha = tip(ref); return sha === null ? undefined : pipelineOf(sha); };
  const mrJson = (mr: Mr) => ({ ...mr, sha: tip(mr.source_branch) ?? undefined, has_conflicts: false, source_project_id: 7, target_project_id: 7, author: { username: options.kitchen ?? "kitchen" }, web_url: `https://gitlab.example/${project}/-/merge_requests/${mr.iid}` });
  const issueJson = (one: Issue) => ({ ...one, user_notes_count: one.notes.filter((n) => !n.system).length, notes: undefined });

  const route = (method: string, path: string, query: URLSearchParams, body: Record<string, unknown>): unknown => {
    if (path === "/user") return { id: 2, username: options.kitchen ?? "kitchen" };
    const base = `/projects/${encodeURIComponent(project)}`;
    if (!path.startsWith(base)) throw new Error(`a project this host does not hold: ${path}`);
    const rest = path.slice(base.length);
    if (rest === "/members/all") return members;
    if (rest === "/labels") { labels.add(String(body.name)); return {}; }
    if (rest === "/issues" && method === "GET") {
      const wanted = query.get("state");
      const list = issues.filter((one) => wanted === null || wanted === "all" || one.state === wanted);
      return (query.get("sort") === "desc" ? [...list].reverse() : list).map(issueJson);
    }
    const one = /^\/issues\/(\d+)(\/.*)?$/.exec(rest);
    if (one !== null) {
      const issue = issues.find((candidate) => candidate.iid === Number(one[1]));
      if (issue === undefined) throw new Error("404 Issue Not Found");
      if (one[2] === "/notes" && method === "POST") { issue.notes.push({ id: ++note, body: String(body.body), system: false, author: { id: 2, username: options.kitchen ?? "kitchen" }, created_at: tick() }); issue.updated_at = tick(); return { id: note }; }
      if (one[2] === "/notes") return issue.notes;
      if (one[2] === "/resource_label_events") return [];
      if (method === "PUT") {
        for (const name of String(body.add_labels ?? "").split(",").filter(Boolean)) if (!issue.labels.includes(name)) issue.labels.push(name);
        issue.labels = issue.labels.filter((name) => !String(body.remove_labels ?? "").split(",").includes(name));
        if (body.state_event === "close") issue.state = "closed";
        if (body.state_event === "reopen") issue.state = "opened";
        if (typeof body.description === "string") issue.description = body.description;
        issue.updated_at = tick();
      }
      return issueJson(issue);
    }
    if (rest === "/repository/branches" && method === "GET") { const search = query.get("search"); return branches().filter((name) => search === null || new RegExp(search).test(name)).map((name) => ({ name })); }
    if (rest === "/repository/branches" && method === "POST") {
      const from = tip(String(query.get("ref")));
      if (from === null) throw new Error("404 Branch Not Found");
      if (tip(String(query.get("branch"))) !== null) throw new Error("400 Branch already exists");
      git(bare, "update-ref", `refs/heads/${query.get("branch")}`, from);
      return {};
    }
    if (/^\/repository\/branches\//.test(rest) && method === "DELETE") { git(bare, "update-ref", "-d", `refs/heads/${decodeURIComponent(rest.split("/").pop() ?? "")}`); return null; }
    if (rest === "/repository/commits") { const sha = tip(String(query.get("ref_name"))); return sha === null ? [] : [{ id: sha, committed_date: tick() }]; }
    if (rest.startsWith("/repository/commits/")) { const sha = tip(decodeURIComponent(rest.split("/").pop() ?? "")); if (sha === null) throw new Error("404 Commit Not Found"); return { id: sha }; }
    if (rest === "/repository/files/.gitlab-ci.yml") { if (show(String(tip(String(query.get("ref")))))(".gitlab-ci.yml") === null) throw new Error("404 File Not Found"); return {}; }
    if (rest === "/pipelines" && method === "GET") {
      const sha = query.get("sha") ?? (query.get("ref") === null ? null : tip(String(query.get("ref"))));
      if (sha !== null) pipelineOf(sha);
      return pipelines.filter((one) => (sha === null || one.sha === sha) && (query.get("ref") === null || one.ref === query.get("ref"))).map(({ trace: _trace, ...kept }) => kept);
    }
    const pipeline = /^\/pipelines\/(\d+)\/jobs$/.exec(rest);
    if (pipeline !== null) {
      const ran = pipelines.find((candidate) => candidate.id === Number(pipeline[1]));
      return ran === undefined || (ran.status === "success" && query.get("scope[]") === "failed") ? [] : [{ id: 100 + ran.id, name: "test", status: ran.status, allow_failure: false, started_at: ran.updated_at }];
    }
    const job = /^\/jobs\/(\d+)\/trace$/.exec(rest);
    if (job !== null) return pipelines.find((candidate) => 100 + candidate.id === Number(job[1]))?.trace ?? "";
    if (rest === "/merge_requests" && method === "POST") {
      if (mrs.some((mr) => mr.state === "opened" && mr.source_branch === body.source_branch)) throw new Error("409 Another open merge request already exists for this source branch");
      const created: Mr = { iid: mrs.length + 1, title: String(body.title), state: "opened", description: String(body.description ?? ""), source_branch: String(body.source_branch), target_branch: String(body.target_branch), merged_at: null, created_at: tick(), updated_at: tick() };
      mrs.push(created);
      return mrJson(created);
    }
    if (rest === "/merge_requests") {
      const state = query.get("state");
      return mrs.filter((mr) => (state === null || state === "all" || mr.state === state) && (query.get("source_branch") === null || mr.source_branch === query.get("source_branch")) && (query.get("target_branch") === null || mr.target_branch === query.get("target_branch"))).map(mrJson);
    }
    const request = /^\/merge_requests\/(\d+)(\/.*)?$/.exec(rest);
    if (request !== null) {
      const mr = mrs.find((candidate) => candidate.iid === Number(request[1]));
      if (mr === undefined) throw new Error("404 Merge Request Not Found");
      if (request[2] === "/merge") {
        if (body.sha !== tip(mr.source_branch)) throw new Error("409 SHA does not match HEAD of source branch");
        const pipeline = forBranch(mr.source_branch);
        if (pipeline?.status === "failed") throw new Error("405 Method Not Allowed: the pipeline has failed");
        git(bare, "update-ref", `refs/heads/${mr.target_branch}`, String(body.sha));
        if (body.should_remove_source_branch === true) git(bare, "update-ref", "-d", `refs/heads/${mr.source_branch}`);
        Object.assign(mr, { state: "merged", merged_at: tick() });
        // The host closes the tickets a merge into its default branch names.
        for (const closed of mr.description.matchAll(/^Closes #(\d+)/gm)) { const issue = issues.find((candidate) => candidate.iid === Number(closed[1])); if (issue !== undefined) issue.state = "closed"; }
        return mrJson(mr);
      }
      if (request[2] === "/notes") return { id: ++note };
      if (request[2] === "/diffs") return [{ diff: git(bare, "diff", `refs/heads/${mr.target_branch}`, String(tip(mr.source_branch))) }];
      if (request[2] === "/pipelines") return {};
      if (method === "PUT") {
        if (typeof body.description === "string") mr.description = body.description;
        if (body.state_event === "close") mr.state = "closed";
      }
      return mrJson(mr);
    }
    throw new Error(`404 the fake host has no route ${method} ${path}`);
  };

  const fetch = (async (url: string, init: { method?: string; body?: unknown } = {}) => {
    const { pathname, searchParams } = new URL(url), path = pathname.replace("/api/v4", ""), method = init.method ?? "GET";
    called.push(`${method} ${path}`);
    try {
      const answer = route(method, path, searchParams, typeof init.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {});
      return typeof answer === "string" ? new Response(answer, { status: 200 }) : new Response(answer === null ? "" : JSON.stringify(answer), { status: answer === null ? 204 : 200 });
    } catch (error) {
      const message = (error as Error).message;
      return new Response(message, { status: Number(/^\d{3}/.exec(message)?.[0] ?? 404) });
    }
  }) as unknown as typeof globalThis.fetch;

  return {
    gl: gitlabApi({ GITLAB_TOKEN: "t" }, { fetch }), fetch, called, issues, mrs, pipelines,
    // A ticket the chef opens.
    open: (title: string, description: string, labels: string[]) => { const issue: Issue = { iid: issues.length + 1, title, description, state: "opened", labels, created_at: tick(), updated_at: tick(), author: { id: 1, username: "chef" }, notes: [] }; issues.push(issue); return issue; },
    tip,
  };
}
