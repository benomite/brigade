// A ticket parked for the chef with no question on it is the kitchen's failure, never a card the chef answers (#6433): the app says so,
// and the supervisor puts it back on the rail or asks the real question, with no gesture from the chef. Any project: only the kitchen's
// own words are read, never a project's. The case replayed: a ticket labelled `parked:chef` whose park comment never reached GitHub.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { readWhatAwaitingTheChef } from "../../../app/src/board/wait-of-chef.ts";
import type { CallGitHub } from "../../../app/src/account/board/client.ts";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { fakeGh, origin, turnsUntil, type FakeIssue } from "../support/fake-kitchen.ts";
import { mainFacts, type Gestures } from "../../src/kitchen/gestures.ts";
import { asksTheChef } from "../../src/shared/design/decisions.ts";
import type { Kind } from "../../src/kitchen/runs.ts";
import { ENV_GIT } from "../outils.ts";

test("a park asks the chef only by its last request with words, or a judge's request; an issue with no comment asks by its own text (#6433)", () => {
  assert.equal(asksTheChef([]), true, "an alert the kitchen opened, or a label set by hand on an issue: its title and body ask");
  assert.equal(asksTheChef(["Parked for the chef by its cook: which colour?"]), true);
  assert.equal(asksTheChef(["The kitchen's supervisor: Parked for the chef: the kitchen cannot unblock it: a guard"]), true);
  assert.equal(asksTheChef(["The pass approves PR #9, but it touches a risk zone"]), true);
  assert.equal(asksTheChef(["Sent back to a cook (try 1/3): red CI"]), false, "the park's comment never posted");
  assert.equal(asksTheChef(["Parked for the chef by its cook: which colour?", "The kitchen's manager: Parked for the chef: "]), false, "the last request has no words");
  assert.equal(asksTheChef(["The kitchen's manager: Parked for the chef: ", "Parked for the chef by its cook: which colour?"]), true, "a newer request with words stands");
  assert.equal(asksTheChef([{ author: "chef", body: "Parked for the chef:\nwhich colour?" }]), true, "its words may start on the next line");
});

test("the supervisor reads a ticket parked for the chef that asks nothing, flagged NO QUESTION; one with a question, an alert with no comment, or a merge waiting is not read as one (#6433)", async () => {
  const comments: Record<number, string[]> = { 1: ["Sent back to a cook (try 1/3): red CI"], 2: ["Parked for the chef by its cook: which colour?"], 3: [], 4: ["The pass approves PR #9, but"] };
  const act = { comments: async (n: number) => (comments[n] ?? []).map((body) => ({ author: "chef", body })), baseFacts: async () => "main" } as unknown as Gestures;
  const issue = (number: number, labels: string[]) => ({ number, title: "t", labels, trusted: true, dependsOn: [] });
  const { parked } = await mainFacts(act, "main", [issue(1, ["fire", "parked:chef"]), issue(2, ["parked:chef"]), issue(3, ["parked:chef"]), issue(4, ["parked:chef", "approved"])]);
  assert.deepEqual(parked, ["#1: NO QUESTION: it is parked for the chef, but no comment asks the chef anything; put it back on the rail (`unpark`), or ask the chef the real question (`chef`). Its last comment: Sent back to a cook (try 1/3): red CI"]);
});

test("the supervisor's prompt puts a ticket parked for the chef without a question back on the rail, or asks the real question, in the pass where it sees it (#6433)", () => {
  const prompt = readFileSync(new URL("../../../agents/kitchen/supervisor.md", import.meta.url), "utf8");
  assert.match(prompt, /\*\*Un ticket garé pour le chef sans question\*\*[^\n]*`NO QUESTION`[^\n]*Dans la passe même où tu le vois, sans attendre le chef : tu le remets sur le rail \(`unpark`\)[^\n]*tu la lui poses \(`chef`/);
});

// The project with one ticket parked for the chef whose park comment is missing, its kitchen with a supervisor that answers `gesture`,
// and the app's reading of what awaits the chef, on the same issues.
function replay(gesture: (n: number) => object) {
  const { root, clone } = origin();
  const fake = fakeGh();
  const issue = fake.add("Validate the identifier field", ["fire", "parked:chef"]);
  const ticket = fake.issues.get(issue) as FakeIssue;
  ticket.comments.push("Sent back to a cook (try 1/3): the field accepts a wrong identifier");
  const answer = JSON.stringify({ type: "result", result: `\`\`\`json\n${JSON.stringify({ actions: [gesture(issue)] })}\n\`\`\`` });
  writeFileSync(join(root, "supervisor.sh"), `#!/bin/sh\ncat > /dev/null\ncat <<'END'\n${answer}\nEND\n`, { mode: 0o755 });
  const launched: Kind[] = [], lines: string[] = [];
  let supervisorInput = "";
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli({ ...ENV_GIT }, clone),
    launch: (kind: Kind, cwd, _write, _calibration, input) => {
      launched.push(kind);
      if (kind === "supervisor") supervisorInput = input;
      return { command: kind === "supervisor" ? join(root, "supervisor.sh") : "true", args: [], input, cwd, env: { ...ENV_GIT }, secrets: {} };
    },
    places: () => 2, supervisorEveryMs: 15 * 60_000, now: () => 10 * 60 * 60_000, log: (line) => lines.push(line),
  });
  const read: CallGitHub = async (path) => {
    const [route = "", query = ""] = path.split("?");
    const first = Number(/(?:^|&)page=(\d+)/.exec(query)?.[1] ?? 1) === 1;
    if (route === "/repos/o/r/issues") {
      const label = decodeURIComponent(/(?:^|&)labels=([^&]+)/.exec(query)?.[1] ?? "");
      return { status: 200, data: first ? [...fake.issues.values()].filter((one) => !one.closed && one.labels.includes(label)).map((one) => ({ number: one.number, title: one.title, html_url: `https://github.com/o/r/issues/${one.number}`, created_at: "2026-12-26T09:00:00Z", labels: one.labels.map((name) => ({ name })) })) : [] };
    }
    const comments = /^\/repos\/o\/r\/issues\/(\d+)\/comments$/.exec(route);
    if (comments !== null) return { status: 200, data: first ? (fake.issues.get(Number(comments[1])) as FakeIssue).comments.map((body, i) => ({ id: i + 1, body, author_association: "OWNER", created_at: "2026-12-26T10:00:00Z" })) : [] };
    return { status: 404, data: null };
  };
  const todo = async () => {
    const seen = await readWhatAwaitingTheChef({ depot: "o/r", appeler: read });
    assert.ok(seen.lue, JSON.stringify(seen));
    return seen.attentes.find((one) => one.ticket === issue);
  };
  return { issue, ticket, kitchen, launched, lines, supervisorInput: () => supervisorInput, todo };
}

test("replay: a ticket parked for the chef without a question is the kitchen's failure in the app, then back on the rail after one supervisor pass, with no gesture from the chef (#6433, 1 and 2)", async () => {
  const { issue, ticket, kitchen, launched, lines, supervisorInput, todo } = replay((n) => ({ unpark: n }));
  const before = await todo();
  assert.equal(before?.chef?.unasked, true, "the app reads it as the kitchen's failure");
  assert.match(before?.ligne ?? "", /^The kitchen failed to ask you a question here: there is nothing to answer\. The kitchen puts it back on the rail, or asks you the real question, on its own within 15 minutes\.$/);
  await turnsUntil(() => launched.includes("supervisor") && !ticket.labels.includes("parked:chef"), () => kitchen.turn(), 50);
  assert.match(supervisorInput(), new RegExp(`#${issue}: NO QUESTION: it is parked for the chef`));
  assert.equal(await todo(), undefined, "nothing awaits the chef any more");
  await turnsUntil(() => launched.includes("cook"), () => kitchen.turn(), 50);
  assert.deepEqual(launched, ["supervisor", "cook"], `a cook takes it again\n${lines.join("\n")}`);
});

test("replay: when the supervisor asks the real question instead, the chef's card is an ordinary question (#6433, 2)", async () => {
  const { ticket, kitchen, launched, todo } = replay((n) => ({ chef: n, question: "Should the field accept spaces between the digit groups?" }));
  await turnsUntil(() => launched.includes("supervisor") && ticket.comments.length > 1, () => kitchen.turn(), 50);
  assert.ok(ticket.labels.includes("parked:chef"));
  const card = await todo();
  assert.equal(card?.chef?.unasked, undefined, "a real question now exists");
  assert.match(card?.chef?.texte ?? "", /^The kitchen's supervisor: Parked for the chef: Should the field accept spaces/);
});
