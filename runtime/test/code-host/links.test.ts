// The links a person follows are given by the code host adapter alone: an issue, a delivery, a commit, a branch (#6344).
import assert from "node:assert/strict";
import { test } from "node:test";
import { closeDelivered } from "../../src/repositories/delivery-closing.ts";
import { askChefBlocked } from "../../src/kitchen/ask-chef.ts";
import { githubCodeHost } from "../../src/code-host/github/github.ts";
import { gitlabCodeHost } from "../../src/code-host/gitlab/gitlab.ts";
import { gitlabApi } from "../../src/code-host/gitlab/api.ts";
import type { Issue } from "../../src/kitchen/decide.ts";

const gl = gitlabApi({ GITLAB_TOKEN: "t" }, { fetch: (async (url: string) => new Response(JSON.stringify(String(url).includes("/merge_requests/9") ? { iid: 9, description: "Closes #7", web_url: "https://gitlab.com/o/r/-/merge_requests/9" } : {}), { status: 200 })) as never });

test("the GitLab adapter gives the links of an issue, a commit and a branch", () => {
  const host = gitlabCodeHost(gl, "o/r");
  assert.equal(host.issueLink(7), "https://gitlab.com/o/r/-/issues/7");
  assert.equal(host.commitLink("abc123"), "https://gitlab.com/o/r/-/commit/abc123");
  assert.equal(host.branchLink("cook/7-github"), "https://gitlab.com/o/r/-/tree/cook/7-github");
});

test("the GitHub adapter gives the links of an issue, a commit and a branch", () => {
  const host = githubCodeHost(async () => "", "o/r");
  assert.equal(host.issueLink(7), "https://github.com/o/r/issues/7");
  assert.equal(host.commitLink("abc123"), "https://github.com/o/r/commit/abc123");
  assert.equal(host.branchLink("epic/3"), "https://github.com/o/r/tree/epic/3");
});

test("the raw-file link of an image follows the code host: a GitLab project gets a GitLab link", () => {
  assert.equal(gitlabCodeHost(gl, "o/r").imageLink("abc123", "docs/captures/7/a.png"), "https://gitlab.com/o/r/-/raw/abc123/docs/captures/7/a.png");
  assert.equal(githubCodeHost(async () => "", "o/r").imageLink("abc123", "docs/captures/7/a.png"), "https://github.com/o/r/blob/abc123/docs/captures/7/a.png?raw=true");
});

test("tickets elsewhere: the issue link follows where the tickets are", () => {
  assert.equal(gitlabCodeHost(gl, "o/r", "https://github.com/t/u/issues/").issueLink(7), "https://github.com/t/u/issues/7");
});

test("a closing reason the kitchen writes on a GitLab project carries a GitLab link", async () => {
  const closed: string[] = [];
  const host = gitlabCodeHost(gl, "o/r");
  await closeDelivered({ close: async (_n: number, text: string) => void closed.push(text), prBody: host.prBody, link: host.link, labels: async () => {} }, { number: 7, labels: [] } as unknown as Issue, 9, { ticketStore: "github", codeHost: "gitlab" });
  assert.deepEqual(closed, ["Delivered: merged in https://gitlab.com/o/r/-/merge_requests/9."]);
});

test("a chef question about a kitchen defect carries the links of Brigade's repository", async () => {
  const said: string[] = [];
  const act = { labels: async () => {}, comment: async (_n: number, text: string) => void said.push(text) };
  await askChefBlocked(act as never, 7, "", { cause: "c", who: "w", gesture: "g", defect: 12, fix: 13 }, "b/brigade");
  assert.match(said[0] as string, /Kitchen defect: https:\/\/github\.com\/b\/brigade\/issues\/12; its fix waits for its merge: https:\/\/github\.com\/b\/brigade\/pull\/13/);
});
