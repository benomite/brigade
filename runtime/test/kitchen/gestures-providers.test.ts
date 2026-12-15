// The kitchen's gestures follow the services the project declares (#5758): the adapters are picked by the declaration, read at each gesture
// (the declaration is read each turn), and a project that declares nothing is GitHub's on both.
import assert from "node:assert/strict";
import { test } from "node:test";
import { gestures } from "../../src/kitchen/github.ts";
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
  assert.deepEqual([...CODE_HOSTS], ["github"]);
  assert.deepEqual(readProviders({}), GITHUB);
  assert.deepEqual(readProviders({ ticketStore: "github" }), GITHUB);
  assert.deepEqual(readProviders({ codeHost: "notion" }), { unreadable: '.brigade/kitchen.json: "codeHost" is "notion": Brigade serves "github"' });
});
