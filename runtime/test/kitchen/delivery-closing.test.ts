// A delivery closes its ticket by itself on one provider; when tickets and code live apart the kitchen closes it, with the delivery's link (#5767).
import assert from "node:assert/strict";
import { test } from "node:test";
import { closeDelivered } from "../../src/repositories/delivery-closing.ts";
import { githubCodeHost } from "../../src/code-host/github/github.ts";
import { gitlabCodeHost } from "../../src/code-host/gitlab/gitlab.ts";
import type { Issue } from "../../src/kitchen/decide.ts";
import { gitlabApi } from "../../src/code-host/gitlab/api.ts";
import type { Provider } from "../../src/code-host/registry.ts";

const issue = (extra: Partial<Issue> = {}) => ({ number: 7, labels: [], ...extra }) as Issue;
const fake = (body: string, link = "https://code.example/o/r/pull/9") => {
  const closed: Array<[number, string, string | undefined]> = [];
  return { closed, act: { close: async (n: number, text: string, reason?: string) => void closed.push([n, text, reason]), prBody: async () => body, link: async () => link, labels: async () => {} } };
};
const mixed: Array<[Provider, Provider]> = [["gitlab", "github"], ["github", "gitlab"]];

for (const [ticketStore, codeHost] of mixed) {
  test(`tickets on ${ticketStore}, code on ${codeHost}: the merged delivery closes its ticket, commented with its link`, async () => {
    const { act, closed } = fake("Closes #7\n\nreport");
    await closeDelivered(act, issue(), 9, { ticketStore, codeHost });
    assert.deepEqual(closed, [[7, "Delivered: merged in https://code.example/o/r/pull/9.", "completed"]]);
  });

  test(`tickets on ${ticketStore}, code on ${codeHost}: a partial delivery (Part of) closes nothing, an epic child is left to its own closing`, async () => {
    const part = fake("Part of #7\n\nreport");
    await closeDelivered(part.act, issue(), 9, { ticketStore, codeHost });
    const child = fake("Closes #7");
    await closeDelivered(child.act, issue({ epic: 3 }), 9, { ticketStore, codeHost });
    assert.deepEqual([part.closed, child.closed], [[], []]);
  });
}

test("a project whose two services are the same provider is closed by the provider alone: no double closing", async () => {
  for (const provider of ["github", "gitlab"] as const) {
    const { act, closed } = fake("Closes #7");
    await closeDelivered(act, issue(), 9, { ticketStore: provider, codeHost: provider });
    assert.deepEqual(closed, []);
  }
});

test("each code host gives the link of a delivery", async () => {
  assert.equal(await githubCodeHost(async () => "", "o/r").link(9), "https://github.com/o/r/pull/9");
  const gl = gitlabApi({ GITLAB_TOKEN: "t" }, { fetch: (async () => new Response(JSON.stringify({ iid: 9, web_url: "https://gitlab.com/o/r/-/merge_requests/9" }), { status: 200 })) as never });
  assert.equal(await gitlabCodeHost(gl, "o/r").link(9), "https://gitlab.com/o/r/-/merge_requests/9");
});
