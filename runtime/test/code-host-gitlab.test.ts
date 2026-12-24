// The code host on GitLab, against a fake GitLab API: every gesture of the delivery half, and what the kitchen reads of the deliveries.
import assert from "node:assert/strict";
import { test } from "node:test";
import { descriptionOf, deliveriesOf, gitlabCodeHost, openDeliveries, previousReport, pullsText } from "../src/code-host/gitlab/gitlab.ts";
import type { Gl, GlCall } from "../src/code-host/gitlab/api.ts";

type Mr = Record<string, unknown>;
const mr = (over: Mr): Mr => ({ iid: 1, title: "t", state: "opened", description: "", source_branch: "cook/5-github", target_branch: "main", sha: "abc", merged_at: null, created_at: "2026-01-01", source_project_id: 9, target_project_id: 9, author: { username: "dev" }, ...over });

// A fake GitLab: `routes` answer "METHOD /path" (the project's path decoded, the query kept); every call is recorded.
function fake(routes: Record<string, (call: GlCall) => unknown>) {
  const seen: string[] = [];
  const answer = async (call: GlCall) => {
    const path = decodeURIComponent(call.path).replace("/projects/o/r", "");
    const key = `${call.method ?? "GET"} ${path}`;
    seen.push(`${key}${call.body === undefined ? "" : ` ${JSON.stringify(call.body)}`}${call.query ? ` ?${JSON.stringify(call.query)}` : ""}`);
    const route = routes[key];
    if (route === undefined) throw new Error(`gitlab ${key}: 404 not routed`);
    return route(call);
  };
  const gl: Gl = { call: answer, text: async (call) => String(await answer(call)), pages: async (call) => (await answer(call)) as unknown[], user: async () => ({ id: 1, username: "kitchen" }), project: (repo, rest = "") => `/projects/${encodeURIComponent(repo)}${rest}` };
  return { gl, seen };
}
const conflict = (text: string) => () => { throw new Error(`gitlab POST /projects/o%2Fr/merge_requests: 409 ${text}`); };

test("a delivery is opened with the report under Closes #N, and Part of #N when the cook says so", async () => {
  let sent: Mr = {};
  const { gl } = fake({ "POST /merge_requests": (call) => { sent = call.body as Mr; return mr({}); } });
  const host = gitlabCodeHost(gl, "o/r");
  assert.equal(await host.openPr(5, "main", "Title", "Did it"), "");
  assert.deepEqual([sent.source_branch, sent.target_branch, sent.title, sent.description, sent.remove_source_branch], ["cook/5-github", "main", "#5 — Title", "Closes #5\n\nDid it\n", true]);
  await host.openPr(5, "main", "Title", "Part of #5\nrest");
  assert.match(String(sent.description), /^Part of #5\n/);
});

test("when the tickets live elsewhere the description links to the ticket by its full URL", async () => {
  assert.equal(descriptionOf(5, "Did it", "https://github.com/o/t/issues"), "Closes https://github.com/o/t/issues/5\n\nDid it\n");
  assert.equal(descriptionOf(5, "Part of #5", "https://github.com/o/t/issues/"), "Part of https://github.com/o/t/issues/5\n\nPart of #5\n");
  let sent: Mr = {};
  const { gl } = fake({ "POST /merge_requests": (call) => { sent = call.body as Mr; return mr({}); } });
  await gitlabCodeHost(gl, "o/r", "https://github.com/o/t/issues").openPr(5, "main", "T", "r");
  assert.match(String(sent.description), /^Closes https:\/\/github\.com\/o\/t\/issues\/5\n/);
});

test("a delivery already open gets the new report, read back; without a report it is left as it is", async () => {
  let description = "Closes #5\n\nold\n";
  const { gl, seen } = fake({
    "POST /merge_requests": conflict("Another open merge request already exists for this source branch: !12"),
    "GET /merge_requests": () => [mr({ iid: 12, description })],
    "PUT /merge_requests/12": (call) => { description = (call.body as { description: string }).description; return mr({ iid: 12, description }); },
  });
  const host = gitlabCodeHost(gl, "o/r");
  assert.equal(await host.openPr(5, "main", "T", "the new report"), "");
  assert.equal(description, "Closes #5\n\nthe new report\n");
  const puts = seen.filter((one) => one.startsWith("PUT")).length;
  assert.equal(await host.openPr(5, "main", "T", ""), "");
  assert.equal(seen.filter((one) => one.startsWith("PUT")).length, puts);
});

test("a report the edit did not keep is said", async () => {
  const { gl } = fake({ "POST /merge_requests": conflict("already exists"), "GET /merge_requests": () => [mr({ iid: 12, description: "stale" })], "PUT /merge_requests/12": () => mr({}) });
  assert.match(await gitlabCodeHost(gl, "o/r").openPr(5, "main", "T", "r"), /does not contain the report/);
});

test("an epic's merge request on a mixed project names its ticket by full URL (#5871)", async () => {
  let sent: Mr = {};
  const { gl } = fake({ "POST /merge_requests": (call) => { sent = call.body as Mr; return mr({}); } });
  await gitlabCodeHost(gl, "o/r", "https://github.com/t/tickets/issues/").openEpicPr(7, "main", "Epic", "Closes #7\n\nall");
  assert.equal(sent.description, "Closes https://github.com/t/tickets/issues/7\n\nall");
});

test("an epic's delivery, its description read and replaced", async () => {
  let sent: Mr = {};
  const { gl } = fake({ "POST /merge_requests": (call) => { sent = call.body as Mr; return mr({ web_url: "https://gitlab.com/o/r/-/merge_requests/3" }); }, "GET /merge_requests/3": () => mr({ description: "body" }), "PUT /merge_requests/3": (call) => { sent = call.body as Mr; return mr({}); } });
  const host = gitlabCodeHost(gl, "o/r");
  assert.equal(await host.openEpicPr(7, "main", "Epic", "all"), "https://gitlab.com/o/r/-/merge_requests/3");
  assert.equal(sent.source_branch, "epic/7");
  assert.equal(await host.prBody(3), "body");
  await host.setPrBody(3, "new");
  assert.deepEqual(sent, { description: "new" });
});

test("a branch is created from another's head, and one that exists is left as it is", async () => {
  const { gl, seen } = fake({ "POST /repository/branches": (call) => { if (call.query?.branch === "epic/7") throw new Error("gitlab POST: 400 Branch already exists"); return {}; } });
  const host = gitlabCodeHost(gl, "o/r");
  await host.createBranch("epic/8", "main");
  await host.createBranch("epic/7", "main");
  assert.match(seen[0]!, /\?\{"branch":"epic\/8","ref":"main"\}/);
  const bad = fake({ "POST /repository/branches": () => { throw new Error("gitlab POST: 403 forbidden"); } });
  await assert.rejects(gitlabCodeHost(bad.gl, "o/r").createBranch("x", "main"), /403/);
});

test("merge names the head the pass judged, removes the source branch, and is refused when the branch moved", async () => {
  const { gl, seen } = fake({ "PUT /merge_requests/4/merge": (call) => {
    if ((call.body as { sha: string }).sha !== "abc") throw new Error("gitlab PUT /merge: 409 SHA does not match HEAD of source branch");
    return mr({ iid: 4, state: "merged" });
  } });
  const host = gitlabCodeHost(gl, "o/r");
  assert.equal(await host.merge(4, "abc"), "");
  assert.match(seen[0]!, /"sha":"abc","should_remove_source_branch":true/);
  await assert.rejects(host.merge(4, "old"), /409 SHA does not match/);
  const open = fake({ "PUT /merge_requests/4/merge": () => mr({ state: "opened" }) });
  await assert.rejects(gitlabCodeHost(open.gl, "o/r").merge(4, "abc"), /was not merged/);
});

test("whether a delivery is merged is its state", async () => {
  let state = "opened";
  const { gl } = fake({ "GET /merge_requests/4": () => mr({ state }) });
  const host = gitlabCodeHost(gl, "o/r");
  assert.equal(await host.isMerged(4), false);
  state = "merged";
  assert.equal(await host.isMerged(4), true);
});

test("closing says why, closes the merge request and deletes its branch (one already gone is no failure)", async () => {
  const { gl, seen } = fake({ "GET /merge_requests/4": () => mr({ source_branch: "cook/5-github" }), "POST /merge_requests/4/notes": () => ({}), "PUT /merge_requests/4": () => ({}), "DELETE /repository/branches/cook/5-github": () => null });
  assert.equal(await gitlabCodeHost(gl, "o/r").closePr(4, "superseded"), "");
  assert.deepEqual(seen.map((one) => one.split(" ").slice(0, 3).join(" ")), ["GET /merge_requests/4", "POST /merge_requests/4/notes {\"body\":\"superseded\"}", "PUT /merge_requests/4 {\"state_event\":\"close\"}", "DELETE /repository/branches/cook/5-github"]);
  const gone = fake({ "GET /merge_requests/4": () => mr({}), "POST /merge_requests/4/notes": () => ({}), "PUT /merge_requests/4": () => ({}), "DELETE /repository/branches/cook/5-github": () => { throw new Error("gitlab DELETE: 404 Branch Not Found"); } });
  assert.equal(await gitlabCodeHost(gone.gl, "o/r").closePr(4, "x"), "");
});

test("restarting a delivery's checks is a new pipeline for the merge request, not a close and reopen", async () => {
  const { gl, seen } = fake({ "POST /merge_requests/4/pipelines": () => ({ id: 1 }) });
  await gitlabCodeHost(gl, "o/r").restartPr(4);
  assert.deepEqual(seen, ["POST /merge_requests/4/pipelines"]);
});

test("the size is the lines added and removed over every page of the diff", async () => {
  const { gl } = fake({ "GET /merge_requests/4/diffs": () => [{ diff: "@@ -1,2 +1,3 @@\n keep\n-old\n+new\n+more\n" }, { diff: "@@ -1 +0,0 @@\n-gone\n" }] });
  assert.deepEqual(await gitlabCodeHost(gl, "o/r").prSize(4), { additions: 2, deletions: 2 });
});

test("the merged history of a branch: its merged and closed merge requests, with opening and merge times", async () => {
  const { gl } = fake({ "GET /merge_requests": (call) => (call.query?.state === "merged" ? [mr({ iid: 2, merged_at: "2026-01-02" })] : [mr({ iid: 3, source_branch: "cook/6-github" })]) });
  assert.deepEqual(await gitlabCodeHost(gl, "o/r").mergedPrs("main"), [{ number: 2, opened: "2026-01-01", merged: "2026-01-02", branch: "cook/5-github" }, { number: 3, opened: "2026-01-01", merged: null, branch: "cook/6-github" }]);
});

test("the open deliveries are those of the kitchen's branches in this project, with whether they conflict", async () => {
  const { gl } = fake({ "GET /pipelines": () => [], "GET /merge_requests": () => [mr({ iid: 1, has_conflicts: true }), mr({ iid: 2, source_branch: "epic/7", has_conflicts: false, sha: "def" }), mr({ iid: 3, source_branch: "feature" }), mr({ iid: 4, source_project_id: 8 })] });
  assert.deepEqual(await openDeliveries(gl, "o/r"), [
    { number: 1, issue: 5, conflicting: true, head: "abc", checks: "none", failing: [] },
    { number: 2, issue: 7, conflicting: false, head: "def", checks: "none", failing: [] },
  ]);
  assert.deepEqual(deliveriesOf([]), []);
});

test("the deliveries text names the merge requests of writers only; a read that fails says why", async () => {
  const { gl } = fake({
    "GET /members/all": () => [{ username: "dev", access_level: 30 }, { username: "guest", access_level: 10 }],
    "GET /merge_requests": () => [mr({ iid: 1, updated_at: "T" }), mr({ iid: 2, author: { username: "guest" } }), mr({ iid: 3, state: "merged", merged_at: "M", source_branch: "other", target_branch: "x" }), mr({ iid: 4, source_branch: "other", target_branch: "y" })],
  });
  assert.equal(await pullsText(gl, "o/r", ["cook/5-github", "x"]), "!1 cook/5-github → main : open, updated at T — t\n!3 other → x : merged at M — t");
  assert.equal(await pullsText(fake({ "GET /members/all": () => [] }).gl, "o/r", null), "could not be read: gitlab GET /merge_requests: 404 not routed");
});

test("the previous report is the description of the ticket's own merge request, without its Closes line, fenced", async () => {
  const members = { "GET /members/all": () => [{ username: "dev", access_level: 40 }] };
  const logs: string[] = [];
  const ask = (m: Mr, issue = 5) => previousReport({ ...fake({ ...members, "GET /merge_requests/4": () => m }), repo: "o/r", mask: (raw) => raw, log: (one) => logs.push(one) }, issue, 4);
  assert.equal(await ask(mr({ description: "Closes #5\n\nThe report" })), "````\nThe report\n````");
  assert.equal(await ask(mr({ description: "Part of https://github.com/o/t/issues/5\n\nThe report" })), "````\nThe report\n````");
  assert.equal(await ask(mr({ description: "x", source_branch: "cook/9-github" })), "");
  assert.equal(await ask(mr({ description: "x", author: { username: "stranger" } })), "");
  assert.equal(await ask(mr({ description: "x", source_project_id: 8 })), "");
  assert.equal(logs.length, 3);
});

test("the CI gestures of the merge-request host are the pipelines' (gitlab-checks.ts)", async () => {
  const host = gitlabCodeHost(fake({ "GET /pipelines": () => [{ id: 3, status: "success", source: "push", sha: "abc" }] }).gl, "o/r");
  assert.equal((await host.runs("abc")).length, 1);
});

test("updating a merge request rebases it, and the head of the base is its last commit", async () => {
  const { gl, seen } = fake({ "PUT /merge_requests/4/rebase": () => ({}), "GET /repository/commits": () => [{ id: "abc" }] });
  const host = gitlabCodeHost(gl, "o/r");
  await host.updatePr(4);
  assert.equal(await host.headOf("main"), "abc");
  assert.equal(seen[0], "PUT /merge_requests/4/rebase");
});
