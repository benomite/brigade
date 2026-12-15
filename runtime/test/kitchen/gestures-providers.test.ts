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

test("a declaration naming GitLab, whose adapters are not written yet, fails at start saying which service is not served", () => {
  assert.throws(() => gestures(async () => "", "o/r", () => ({ ticketStore: "gitlab", codeHost: "github" })), /the ticket store \(tickets\) is declared on GitLab, which Brigade does not serve yet/);
  assert.throws(() => gestures(async () => "", "o/r", () => ({ ticketStore: "github", codeHost: "gitlab" })), /the code host \(code, deliveries and CI\) is declared on GitLab, which Brigade does not serve yet/);
  assert.equal(ADAPTERS.ticketStore.gitlab, undefined);
});
