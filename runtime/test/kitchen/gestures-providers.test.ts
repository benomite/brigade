// The kitchen's gestures follow the services the project declares (#5758): the adapters are picked by the declaration, read at each gesture
// (the declaration is read each turn), and a project that declares nothing is GitHub's on both.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ADAPTERS, gestures, type Adapters, type Provider } from "../../src/kitchen/github.ts";
import { gitlabApi } from "../../src/kitchen/gitlab.ts";
import { CODE_HOSTS, GITHUB, readProviders, TICKET_STORES } from "../../src/shared/providers.ts";

test("a project that declares nothing is GitHub's for both services, and its gestures reach each", async () => {
  const calls: string[][] = [];
  const act = gestures(async (args) => (calls.push(args), "[]"), "o/r");
  await act.comment(5, "hello");
  assert.ok(calls.some((args) => args[0] === "issue" && args[1] === "comment"), JSON.stringify(calls));
  assert.deepEqual(GITHUB, { ticketStore: "github", codeHost: "github" });
});

test("the declaration is read at each gesture, not once", async () => {
  let read = 0;
  const act = gestures(async () => "{}", "o/r", () => (read++, GITHUB));
  await act.comment(5, "a").catch(() => undefined);
  await act.comment(5, "b").catch(() => undefined);
  assert.ok(read >= 2, `read ${read} times`);
});

test("every service name the project may declare has an adapter; any other is refused with the names that are served", () => {
  assert.deepEqual([...TICKET_STORES], ["github"]);
  assert.deepEqual([...CODE_HOSTS], ["github", "gitlab"]);
  assert.deepEqual(readProviders({ codeHost: "gitlab" }), { ticketStore: "github", codeHost: "gitlab" });
  assert.deepEqual(readProviders({}), GITHUB);
  assert.deepEqual(readProviders({ ticketStore: "github" }), GITHUB);
  assert.deepEqual(readProviders({ codeHost: "notion" }), { unreadable: '.brigade/kitchen.json: "codeHost" is "notion": Brigade serves "github", "gitlab"' });
});

// Fakes for the adapters of GitLab, which other tickets of the epic write: each answers `comment` or `openPr` with the provider that served it.
const fakes: Adapters = {
  ticketStore: { github: () => ({ comment: async () => "github-tickets" }) as never, gitlab: () => ({ comment: async () => "gitlab-tickets" }) as never },
  codeHost: { github: () => ({ openPr: async () => "github-code" }) as never, gitlab: () => ({ openPr: async () => "gitlab-code" }) as never },
};
const gl = gitlabApi({});
async function served(ticketStore: Provider, codeHost: Provider) {
  const act = gestures(async () => "", "o/r", () => ({ ticketStore, codeHost }), gl, fakes) as unknown as { comment: () => Promise<string>; openPr: () => Promise<string> };
  return [await act.comment(), await act.openPr()];
}

test("a declaration picks the adapter of each service on its own: GitLab/GitHub, GitHub/GitLab, GitLab/GitLab", async () => {
  assert.deepEqual(await served("gitlab", "github"), ["gitlab-tickets", "github-code"]);
  assert.deepEqual(await served("github", "gitlab"), ["github-tickets", "gitlab-code"]);
  assert.deepEqual(await served("gitlab", "gitlab"), ["gitlab-tickets", "gitlab-code"]);
  assert.deepEqual(await served("github", "github"), ["github-tickets", "github-code"]);
});

test("a project whose tickets are on GitLab starts with the real adapters: its queue reads GitLab's issues and, from GitHub, the deliveries and the epic branches", async () => {
  const gh = async (args: string[]) => (args.includes("graphql") ? JSON.stringify({ data: { repository: { refs: { nodes: [{ name: "7" }, { name: "x" }] }, pullRequests: { nodes: [{ number: 9, headRefName: "cook/3-github", headRefOid: "abc", mergeable: "MERGEABLE", commits: { nodes: [] } }] } } } }) : "");
  const paths: string[] = [];
  const fetchGl = gitlabApi({ GITLAB_TOKEN: "t" }, { fetch: (async (url: string) => {
    const path = new URL(url).pathname.replace("/api/v4", "");
    paths.push(path);
    const body = path === "/user" ? { id: 1, username: "kitchen" } : path.endsWith("/members/all") ? [{ id: 1, username: "kitchen", access_level: 40 }] : path.endsWith("/issues") ? [{ iid: 7, title: "t", description: "Epic: #4", state: "opened", created_at: "", labels: [], author: { id: 1, username: "kitchen" } }] : [];
    return new Response(JSON.stringify(body), { status: 200 });
  }) as never });
  const act = gestures(gh, "o/r", () => ({ ticketStore: "gitlab", codeHost: "github" }), fetchGl);
  const state = await act.queue();
  assert.deepEqual(state.issues.map((one) => [one.number, one.epic, one.trusted, one.split]), [[7, 4, true, true]]);
  assert.deepEqual(state.prs.map((one) => [one.number, one.issue]), [[9, 3]]);
  assert.deepEqual(state.epicBranches, [7]);
  assert.equal(state.viewer, "kitchen");
  assert.ok(paths.some((path) => path.endsWith("/issues")), paths.join(" "));
});

test("a code host declared on GitLab fails at start, naming the service; the ticket store's GitLab adapter is served", () => {
  assert.throws(() => gestures(async () => "", "o/r", () => ({ ticketStore: "github", codeHost: "gitlab" })), /the code host \(code, deliveries and CI\) is declared on GitLab, which Brigade does not serve yet/);
  assert.throws(() => gestures(async () => "", "o/r", () => ({ ticketStore: "gitlab", codeHost: "gitlab" })), /GitLab/);
  assert.equal(typeof ADAPTERS.ticketStore.gitlab, "function");
});

test("the reader of a GitLab code host gives its epic branches and its open deliveries", async () => {
  const fetchGl = gitlabApi({ GITLAB_TOKEN: "t" }, { fetch: (async (url: string) => {
    const path = new URL(url).pathname;
    const body = path.endsWith("/repository/branches") ? [{ name: "epic/12" }, { name: "epic/x" }] : [{ iid: 3, title: "t", state: "opened", description: "", source_branch: "cook/8-github", target_branch: "main", sha: "abc", source_project_id: 1, target_project_id: 1, merged_at: null, created_at: "" }];
    return new Response(JSON.stringify(body), { status: 200 });
  }) as never });
  const { hostReader } = await import("../../src/code-host/reader.ts");
  const read = await hostReader("gitlab", { gh: async () => "", gl: fetchGl }, "o/r")();
  assert.deepEqual(read.epicBranches, [12]);
  assert.deepEqual(read.prs.map((one) => [one.number, one.issue]), [[3, 8]]);
});
