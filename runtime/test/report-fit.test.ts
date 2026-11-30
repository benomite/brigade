// A report too short for its ticket no longer replaces a complete one (#5005): length alone does not decide.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { keptDeliveries } from "../src/kept-deliveries.ts";
import { criteriaOf, fits } from "../src/report-fit.ts";
import type { Issue } from "../src/kitchen/decide.ts";

const ticket = "# #1 t\n\n## Context\nx\n\n## Acceptance criteria\n1. A first thing\n2. A second thing\n\n## Notes\n3. not a criterion\n";
const complete = (tag: string) => `Closes #1\n\nCriterion 1: served by ${tag}, with its test\nCriterion 2: served by ${tag}, with its test`;
const shortAnswer = "Understood, the notification is handled: nothing more to change on my side.";
const issue = { number: 1, title: "t", labels: [], trusted: true } as unknown as Issue;

function setup(published: string, failures = 0) {
  let failed = 0;
  const bodies: Array<string> = [];
  const comments: string[] = [];
  let body = published;
  const git = async (_dir: string, args: string[]) => (args[0] === "rev-parse" ? "abc\n" : "");
  const act = {
    openPr: async (_n: number, _b: string, _t: string, report = "") => { if (failed++ < failures) throw new Error("gh pr create failed"); if (report !== "") { body = report; bodies.push(report); } return ""; },
    prBody: async () => body,
    comment: async (_n: number, text: string) => { comments.push(text); },
    labels: async () => "",
  };
  const kept = keptDeliveries({ dir: mkdtempSync(join(tmpdir(), "kept-")), clone: "c", git, act: act as never, mask: (raw) => raw, log: () => {}, toCook: async () => {} });
  return { kept, bodies, comments, body: () => body };
}

test("the criteria of a ticket are the numbered list under its acceptance criteria", () => {
  assert.equal(criteriaOf(ticket), 2);
  assert.equal(criteriaOf("# #1 t\n\nno list"), 0);
  assert.ok(fits(complete("a"), 2));
  assert.ok(!fits(shortAnswer, 2));
  assert.ok(fits(shortAnswer, 0), "a ticket without a list keeps the length rule");
});

test("a complete report followed by the short answer of #4960 stays in the PR description, and the ticket says so (#5005, 1, 3)", async () => {
  const k = setup(complete("first"));
  await k.kept.deliver(issue, "wt", "main", shortAnswer, ticket);
  assert.equal(k.body(), complete("first"));
  assert.deepEqual(k.bodies, []);
  assert.match(k.comments.join("\n"), /does not answer all of its ticket's criteria .*: the PR description, which does, stays as it is/);
});

test("the same commit delivered again with a short answer keeps the complete report it was kept with (#5005, 1)", async () => {
  const k = setup("", 1);
  await k.kept.deliver(issue, "wt", "main", complete("first"), ticket); // its pull request fails: the report is kept
  assert.equal(k.body(), "");
  await k.kept.deliver(issue, "wt", "main", shortAnswer, ticket);
  assert.equal(k.body(), complete("first"));
});

test("a new complete report rightly replaces an older one (#5005, 3)", async () => {
  const k = setup(complete("first"));
  await k.kept.deliver(issue, "wt", "main", complete("second"), ticket);
  assert.equal(k.body(), complete("second"));
  assert.deepEqual(k.comments, []);
});

test("a short report still becomes the description when none complete is there to keep (#5005, 2)", async () => {
  const k = setup("Closes #1\n");
  await k.kept.deliver(issue, "wt", "main", shortAnswer, ticket);
  assert.equal(k.body(), shortAnswer);
});
