// The app's code host on gitlab.com (#5771), against a fake GitLab API: open and merged merge requests on the board, a pipeline's status,
// a settings change opened as a merge request, the links. Nothing goes through the network: the client's transport is a fake.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { AnswerGitHub, CallGitHub } from "../../src/account/board/client.ts";
import { readKitchenBoard } from "../../src/board/kitchen-board.ts";
import { proposeTheFile, readTheFile } from "../../src/caps-duration.ts";
import { API_GITLAB, gitlabClient, gitlabHost, gitlabLinks, glabPull, onAnswer } from "../../src/code-host/gitlab.ts";
import { codeHostOf } from "../../src/gestures/providers.ts";
import { holdTheGreenOfMain } from "../../src/main-green-github.ts";

const PROJECT = "chef/parade";
const API = `/projects/chef%2Fparade`;
const NOW = new Date("2026-12-15T12:00:00Z").getTime();
const ok = (data: unknown, status = 200): AnswerGitHub => ({ status, data });
const mr = (iid: number, state: string, extra: object = {}) => ({
  iid, title: `#${iid + 1} — Ticket ${iid + 1}`, description: `Closes #${iid + 1}`, state, source_branch: `cook/${iid + 1}-github`, target_branch: "main", sha: `sha${iid}`,
  web_url: `https://gitlab.com/${PROJECT}/-/merge_requests/${iid}`, created_at: "2026-12-15T09:00:00Z", updated_at: "2026-12-15T11:00:00Z", author: { username: "brigade" }, ...extra,
});

// A GitLab that answers by path and keeps every request it got.
function gitlab(answer: (method: string, path: string, body?: unknown) => AnswerGitHub | undefined) {
  const seen: { method: string; path: string; headers: Record<string, string>; body?: unknown }[] = [];
  const handle = (method: string, address: string, headers: Record<string, string>, body?: unknown): AnswerGitHub => {
    const path = address.slice(API_GITLAB.length);
    seen.push({ method, path, headers, ...(body === undefined ? {} : { body }) });
    return answer(method, path, body) ?? { status: 404, data: { message: "404 Not found" } };
  };
  const client = gitlabClient({ token: async () => "glpat-fake", send: async (address, headers) => handle("GET", address, headers), write: async (method, address, headers, body) => handle(method, address, headers, body) });
  return { seen, client };
}

describe("the board reads deliveries from GitLab", () => {
  test("an open merge request is a card's delivery, a merged one is served, both linked to gitlab.com", async () => {
    const fake = gitlab((method, path) => {
      if (path.startsWith(`${API}/merge_requests?state=opened`)) return ok([mr(40, "opened")]);
      if (path.startsWith(`${API}/merge_requests?state=all&order_by=updated_at`)) return ok([mr(41, "merged", { merged_at: "2026-12-15T10:00:00Z" }), mr(40, "opened")]);
      if (path.includes("target_branch=")) return ok([]);
      return undefined;
    });
    const issues = [
      { number: 41, title: "Ticket 41", html_url: "https://github.com/chef/parade/issues/41", labels: [{ name: "fire" }, { name: "in-pass" }], body: "", created_at: "2026-12-14T09:00:00Z" },
    ];
    const github: CallGitHub = async (path) => (path.includes("/issues?") ? ok(issues) : ok([]));
    const read = async (path: string) => {
      const answer = await fake.client.lire(path);
      if (answer.status !== 200) throw new Error(`GitLab answered HTTP ${answer.status}`);
      return answer.data;
    };
    const { board } = await readKitchenBoard({ depot: "chef/parade", appeler: github, now: NOW, host: gitlabHost(PROJECT, read) });
    const cards = new Map(board.columns.flatMap((column) => column.cards.map((card) => [card.ticket, { column: column.key, card }] as const)));
    assert.equal(cards.get(41)?.column, "pass");
    assert.deepEqual(cards.get(41)?.card.pr, { number: 40, url: `https://gitlab.com/${PROJECT}/-/merge_requests/40` });
    assert.ok(fake.seen.every((one) => one.headers["PRIVATE-TOKEN"] === "glpat-fake"));
    // The open one, then the closed since the day before: only the merged one comes back from the closed read.
    const merged = await gitlabHost(PROJECT, read).closedPulls(NOW - 86_400_000);
    assert.deepEqual(merged.map((one) => [one.number, one.merged_at, one.html_url]), [[41, "2026-12-15T10:00:00Z", `https://gitlab.com/${PROJECT}/-/merge_requests/41`]]);
  });

  test("a delivery reads with Brigade's words: number, branches, state", async () => {
    const fake = gitlab((_, path) => (path === `${API}/merge_requests/7` ? ok(mr(7, "closed", { target_branch: "epic/5759" })) : undefined));
    const pull = (await gitlabHost(PROJECT, async (path) => (await fake.client.lire(path)).data).pull(7)) as Record<string, any>;
    assert.equal(pull.number, 7);
    assert.equal(pull.state, "closed");
    assert.equal(pull.head.ref, "cook/8-github");
    assert.equal(pull.base.ref, "epic/5759");
    assert.equal(pull.body, "Closes #8");
  });

  test("the deliveries closed onto an epic's branch are asked by that branch", async () => {
    const fake = gitlab((_, path) => (path.includes("target_branch=epic%2F5759") ? ok([mr(9, "merged", { target_branch: "epic/5759", merged_at: "2026-12-15T08:00:00Z" }), mr(10, "opened")]) : undefined));
    const closed = await gitlabHost(PROJECT, async (path) => (await fake.client.lire(path)).data).closedOnEpic(5759);
    assert.deepEqual(closed.map((one) => one.number), [9]);
  });
});

describe("a pipeline is the checks of main", () => {
  const greenWith = async (commit: unknown) => {
    const fake = gitlab((_, path) => (path === `${API}/repository/commits/main` ? ok(commit) : undefined));
    const green = holdTheGreenOfMain({ appeler: fake.client.lire, hoteDe: (project) => gitlabHost(project, fake.client.lire, undefined, onAnswer) });
    return (await green.lire(PROJECT, true, "main"))?.etat;
  };
  test("success is green, running is checking, failed is red, no pipeline is nothing", async () => {
    assert.equal(await greenWith({ last_pipeline: { status: "success" } }), "green");
    assert.equal(await greenWith({ last_pipeline: { status: "running" } }), "checking");
    assert.equal(await greenWith({ last_pipeline: { status: "pending" } }), "checking");
    assert.equal(await greenWith({ last_pipeline: { status: "failed" } }), "red");
    assert.equal(await greenWith({ last_pipeline: { status: "canceled" } }), "red");
    assert.equal(await greenWith({ last_pipeline: null }), null);
  });
  test("a project GitLab does not give is nothing, never green", async () => {
    const fake = gitlab(() => undefined);
    const green = holdTheGreenOfMain({ appeler: fake.client.lire, hoteDe: (project) => gitlabHost(project, fake.client.lire, undefined, onAnswer) });
    assert.equal((await green.lire(PROJECT, true, "main"))?.etat, null);
  });
});

describe("a settings change opens a merge request", () => {
  function projectOnGitLab() {
    return gitlab((method, path, body) => {
      if (method === "GET" && path === `${API}`) return ok({ path_with_namespace: PROJECT, default_branch: "main", permissions: { project_access: { access_level: 30 } } });
      if (method === "GET" && path === `${API}/repository/branches/main`) return ok({ name: "main", commit: { id: "c0ffee" } });
      if (method === "GET" && path.startsWith(`${API}/repository/files/.claude%2Fbrigade%2Fprojet.json?ref=main`)) return ok({ file_name: "projet.json", file_path: ".claude/brigade/projet.json", encoding: "base64", content: Buffer.from('{"drift":{"a":1}}').toString("base64"), last_commit_id: "lc1" });
      if (method === "POST" && path === `${API}/repository/branches`) return ok({ name: (body as { branch: string }).branch }, 201);
      if (method === "PUT" && path.startsWith(`${API}/repository/files/`)) return ok({ file_path: "x" }, 200);
      if (method === "POST" && path === `${API}/merge_requests`) return ok(mr(52, "opened", { source_branch: (body as { source_branch: string }).source_branch }), 201);
      if (method === "DELETE") return { status: 204, data: "" };
      return undefined;
    });
  }
  test("the file is read, written on a new branch from main's head, and a merge request opened towards main", async () => {
    const fake = projectOnGitLab();
    const host = gitlabHost<AnswerGitHub>(PROJECT, fake.client.lire, fake.client.ecrire, onAnswer);
    const file = await readTheFile(fake.client, PROJECT, "main", host);
    assert.deepEqual(file, { contenu: { drift: { a: 1 } }, sha: "lc1" });
    const opened = await proposeTheFile(fake.client, PROJECT, "main", { texte: '{"drift":{"a":2}}', sha: file.sha, dit: "set a", ou: "test", hote: host });
    assert.equal(opened.numero, 52);
    assert.equal(opened.pr, `https://gitlab.com/${PROJECT}/-/merge_requests/52`);
    const writes = fake.seen.filter((one) => one.method !== "GET");
    assert.deepEqual(writes.map((one) => `${one.method} ${one.path.split("?")[0]}`), [`POST ${API}/repository/branches`, `PUT ${API}/repository/files/.claude%2Fbrigade%2Fprojet.json`, `POST ${API}/merge_requests`]);
    const branch = (writes[0]?.body as { branch: string; ref: string });
    assert.equal(branch.ref, "c0ffee");
    assert.match(branch.branch, /^brigade\/setting-set-a-/);
    const put = writes[1]?.body as Record<string, string>;
    assert.equal(put.branch, branch.branch);
    assert.equal(put.last_commit_id, "lc1");
    assert.equal(Buffer.from(put.content, "base64").toString(), '{"drift":{"a":2}}');
    const request = writes[2]?.body as Record<string, string>;
    assert.equal(request.source_branch, branch.branch);
    assert.equal(request.target_branch, "main");
  });
  test("a merge request GitLab refuses removes the branch it made, and says why", async () => {
    const fake = gitlab((method, path, body) => {
      if (method === "GET" && path === `${API}/repository/branches/main`) return ok({ commit: { id: "c0ffee" } });
      if (method === "POST" && path === `${API}/repository/branches`) return ok({}, 201);
      if (method === "POST" && path.includes("/repository/files/")) return ok({}, 201);
      if (method === "POST" && path === `${API}/merge_requests`) return ok({ message: "Source branch does not exist" }, 400);
      if (method === "DELETE") return { status: 204, data: "" };
      return undefined;
    });
    const host = gitlabHost<AnswerGitHub>(PROJECT, fake.client.lire, fake.client.ecrire, onAnswer);
    await assert.rejects(proposeTheFile(fake.client, PROJECT, "main", { texte: "{}", sha: null, dit: "set b", ou: "test", hote: host }), /refused the pull request.*400/);
    assert.ok(fake.seen.some((one) => one.method === "DELETE" && one.path.startsWith(`${API}/repository/branches/brigade%2Fsetting-set-b-`)));
    assert.equal(fake.seen.find((one) => one.path.includes("/repository/files/"))?.method, "POST");
  });
});

describe("the project's code host is picked by its name", () => {
  test("`gitlab` is GitLab's, `github` GitHub's", async () => {
    const paths: string[] = [];
    const read = async (path: string) => (paths.push(path), []);
    await codeHostOf("gitlab", PROJECT, read).openPulls();
    await codeHostOf("github", PROJECT, read).openPulls();
    assert.match(paths[0]!, /^\/projects\/chef%2Fparade\/merge_requests\?state=opened/);
    assert.match(paths[1]!, /^\/repos\/chef\/parade\/pulls\?state=open/);
  });
});

describe("the links open on gitlab.com", () => {
  test("a delivery, a commit, a pipeline", () => {
    assert.equal(gitlabLinks.delivery(PROJECT, 5), "https://gitlab.com/chef/parade/-/merge_requests/5");
    assert.equal(gitlabLinks.commit(PROJECT, "abc"), "https://gitlab.com/chef/parade/-/commit/abc");
    assert.equal(gitlabLinks.pipeline(PROJECT, 9), "https://gitlab.com/chef/parade/-/pipelines/9");
  });
  test("the demo plays glab's arguments", () => {
    assert.deepEqual(glabPull.merge(3, PROJECT), ["mr", "merge", "3", "--repo", PROJECT, "--squash", "--yes"]);
  });
});
