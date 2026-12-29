// The one review card has two places (#5983): in the chef's TODO when the judge is the chef, under « Awaiting others » when it is another
// human of the project. Played on a fake GitHub, through the reading the desktop and the phone make and the share of the connected account.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withWhatAwaitingTheChef } from "../../src/board/wait-of-chef.ts";
import type { CallGitHub } from "../../src/account/board/client.ts";
import { readTheBoardOfRepository } from "../../src/board/read.ts";
import { shareTheCards } from "../../src/vue/connection-github/cards-assigned.ts";

const REPOSITORY = "acme/kitchen";
const HEAD = "a".repeat(40);
const request = (judge: string, images: string) => `The pass approves PR #9, but it changes screens: it waits for ${judge}.\n\n<!-- brigade:review-request judge=${judge} pr=9 head=${HEAD} images=${images} change=abc -->`;
const comments = new Map<number, string>([[1, request("chef", "b".repeat(64))], [2, request("alice", "none")], [3, request("alice", "b".repeat(64))]]);

const github: CallGitHub = async (path) => {
  const ok = (data: unknown) => ({ status: 200, data });
  if (/\/issues\?/.test(path)) return ok([...comments.keys()].map((n) => ({ number: n, title: `Ticket ${n}`, html_url: `https://github.com/${REPOSITORY}/issues/${n}`, created_at: "2026-11-01T00:00:00Z", labels: [{ name: "parked:chef" }], assignees: n === 3 ? [{ login: "bob" }] : [] })));
  if (path.includes("/pulls")) return ok([]);
  const [, n, what] = /\/issues\/(\d+)\/(comments|timeline)/.exec(path) ?? [];
  if (what === "comments") return ok([{ id: 7, body: comments.get(Number(n)), created_at: "2026-11-30T09:00:00Z", author_association: "OWNER" }]);
  return what === "timeline" ? ok([]) : { status: 404, data: {} };
};

const read = async (login: string) => {
  const share = async <T extends { assignes?: readonly string[] }>(waits: readonly T[]) => shareTheCards(waits, { login, chef: "benoit" });
  const board = await readTheBoardOfRepository({ depot: REPOSITORY, appeler: github, maintenant: () => new Date("2026-11-30T12:00:00Z") });
  const seen = await withWhatAwaitingTheChef(board, github, share);
  assert.ok(seen.lu, JSON.stringify(seen));
  return seen.faits as unknown as { attend: { ticket: number; chef?: { design?: string } }[]; attendAutres?: { ticket: number; qui: string[]; chef?: { design?: string } }[] };
};

test("the chef sees the review judged by the chef in their TODO, and the ones judged by another human under Awaiting others, whatever their proof", async () => {
  const facts = await read("benoit");
  assert.deepEqual(facts.attend.map(({ ticket, chef }) => [ticket, chef?.design]), [[1, "review"]]);
  assert.deepEqual(facts.attendAutres?.map(({ ticket, qui, chef }) => [ticket, qui, chef?.design]), [[2, ["alice"], "review"], [3, ["alice"], "review"]]);
});

test("the named judge sees the review they are asked in their own TODO, even when the issue is assigned to someone else", async () => {
  const facts = await read("alice");
  assert.deepEqual(facts.attend.map(({ ticket }) => ticket), [2, 3]);
  assert.deepEqual(facts.attendAutres?.map(({ ticket }) => ticket), [1]);
});
