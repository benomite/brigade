import assert from "node:assert/strict";
import { test } from "node:test";
import { applyAgentActions } from "../../src/kitchen/agents.ts";
import { gestures } from "../../src/code-host/registry.ts";
import type { Issue } from "../../src/kitchen/decide.ts";

// A fake GitHub holding one ticket: `close` says how `gh issue close` behaves.
function fakeGitHub(close: "closes" | "refused" | "lies") {
  const ticket = { open: true, comments: [] as string[] };
  const calls: string[][] = [];
  const gh = async (args: string[], input?: string) => {
    calls.push(args);
    if (args[0] === "issue" && args[1] === "close") {
      if (close === "refused") throw new Error("gh issue close 5: GraphQL: Resource not accessible by integration (closeIssue)");
      if (close === "closes") ticket.open = false;
      return "";
    }
    if (args[0] === "issue" && args[1] === "comment") return (ticket.comments.push(input ?? ""), "");
    if (args[0] === "api" && args.at(-1)?.includes("/comments")) return JSON.stringify([ticket.comments.map((body) => ({ body }))]);
    if (args[0] === "api" && args[1] === "repos/o/r/issues/5") return JSON.stringify({ state: ticket.open ? "open" : "closed" });
    throw new Error(`fake gh: ${args.join(" ")}`);
  };
  return { gh, ticket, calls };
}

const supervisorCloses = async (fake: ReturnType<typeof fakeGitHub>) => {
  const lines: string[] = [];
  const issues = new Map<number, Issue>([[5, { number: 5, title: "t", labels: ["parked"], trusted: true, dependsOn: [] }]]);
  const acted = await applyAgentActions([{ close: 5, reason: "already reached by #4900" }], { act: gestures(fake.gh, "o/r"), issues, log: (line) => lines.push(line), who: "supervisor" });
  return { lines, acted };
};

test("a closing the supervisor decides is closed on GitHub, read back closed, and only then commented (#4941)", async () => {
  const fake = fakeGitHub("closes");
  const { lines, acted } = await supervisorCloses(fake);
  assert.equal(fake.ticket.open, false);
  assert.deepEqual(fake.calls.map((args) => args.slice(0, 2).join(" ")), ["issue close", "api repos/o/r/issues/5", "issue comment"]);
  assert.ok(!fake.calls[0]?.includes("--comment"), "the closing comment is never posted with the close command");
  assert.deepEqual(fake.ticket.comments, ["The kitchen's supervisor: Closed: already reached by #4900"]);
  assert.deepEqual(lines, ["supervisor: #5 closed"]);
  assert.deepEqual([...acted], [5]);
});

test("a refused closing says so on the ticket with the reason, is never reported closed, and a retry does not say it again (#4941)", async () => {
  const fake = fakeGitHub("refused");
  const { lines, acted } = await supervisorCloses(fake);
  assert.equal(fake.ticket.open, true);
  assert.equal(fake.ticket.comments.length, 1);
  assert.match(fake.ticket.comments[0] ?? "", /^The kitchen could not close this ticket: gh issue close 5: GraphQL: Resource not accessible by integration/);
  assert.match(fake.ticket.comments[0] ?? "", /> The kitchen's supervisor: Closed: already reached by #4900/);
  assert.ok(!lines.some((line) => / closed$/.test(line)), lines.join("\n"));
  assert.match(lines.join("\n"), /supervisor: gesture failed — #5 not closed — gh issue close 5: GraphQL/);
  assert.deepEqual([...acted], []);
  await supervisorCloses(fake);
  assert.equal(fake.ticket.comments.length, 1, "the retry posts the same failure comment again");
});

test("a close command that succeeds while the ticket stays open is a failed closing (#4941)", async () => {
  const fake = fakeGitHub("lies");
  const { lines, acted } = await supervisorCloses(fake);
  assert.equal(fake.ticket.open, true);
  assert.equal(fake.ticket.comments.length, 1);
  assert.match(fake.ticket.comments[0] ?? "", /^The kitchen could not close this ticket: the close command succeeded, but GitHub still shows the ticket open/);
  assert.doesNotMatch(fake.ticket.comments[0] ?? "", /^The kitchen's supervisor: Closed/);
  assert.ok(!lines.some((line) => / closed$/.test(line)), lines.join("\n"));
  assert.deepEqual([...acted], []);
  await supervisorCloses(fake);
  assert.equal(fake.ticket.comments.length, 1);
});
