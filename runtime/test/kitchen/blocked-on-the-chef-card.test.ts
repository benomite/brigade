// A ticket the kitchen cannot unblock itself reaches the chef's view without the chef asking, and a chef's answer in words sends
// no cook to the same wall (#6059). The case replayed is benomite/lectore#30: a cook refused twice by the kitchen's guard on a file
// under `.claude/`, whose fix was filed on Brigade and waited for its merge.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { readWhatAwaitingTheChef } from "../../../app/src/board/wait-of-chef.ts";
import { answerOnGithub, commentOfAnswer } from "../../../app/src/board-actions/answer-github.ts";
import type { CallGitHub } from "../../../app/src/account/board/client.ts";
import { shapeOfChef } from "../../../app/src/board/todo-github.ts";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { fakeGh, origin, turnsUntil, type FakeIssue } from "../support/fake-kitchen.ts";
import { answeredBlock } from "../../src/kitchen/ask-chef.ts";
import { applyAgentActions } from "../../src/kitchen/agents.ts";
import { mainFacts, type Gestures } from "../../src/kitchen/gestures.ts"; import { type Gh } from "../../src/code-host/github/gh.ts";
import type { Kind } from "../../src/kitchen/runs.ts";
import type { Issue } from "../../src/kitchen/decide.ts";
import { ENV_GIT } from "../outils.ts";

const GUARD = "Parked for the supervisor by its cook: the kitchen's guard refuses my write of .claude/brigade/worktree-setup.sh, whatever the ticket or a comment authorizes";
const BLOCKED = { blocked: 1, cause: "the kitchen's guard refuses a cook any write of .claude/brigade/worktree-setup.sh, and an authorization in a comment does not lift it", who: "the second, or you", gesture: "the second can take this ticket and write the file, or you can write it on the ticket's branch", defect: 6057, fix: 6058 };
const ANSWER = JSON.stringify({ type: "result", result: `#1 cannot move until the guard is fixed.\n\`\`\`json\n${JSON.stringify({ actions: [BLOCKED] })}\n\`\`\`` });
const SUPERVISOR = `#!/bin/sh\ncat > /dev/null\ncat <<'END'\n${ANSWER}\nEND\n`;

// The project of #30 after its second refusal, its kitchen with a supervisor at every turn, and the app's reading and answer on the same issues.
function replay() {
  const { root, clone } = origin();
  const fake = fakeGh();
  const issue = fake.add("Write the worktree setup", ["fire", "try:2", "parked"]);
  const ticket = fake.issues.get(issue) as FakeIssue;
  ticket.comments.push("Sent back to a cook: the guard refused the write", GUARD);
  // Brigade's kitchen defects, with the pull request that closes each, as `gh issue list --json closedByPullRequestsReferences` gives them.
  const gh: Gh = (args, input) => (args[0] === "issue" && args[1] === "list" && args.includes("kitchen-defect")
    ? Promise.resolve(JSON.stringify([{ number: 6057, title: "A cook cannot write a file under .claude/ that the chef authorized", state: "OPEN", closedByPullRequestsReferences: [{ number: 6058 }] }]))
    : fake.gh(args, input));
  const launched: Kind[] = [], lines: string[] = [];
  let supervisorInput = "";
  writeFileSync(join(root, "supervisor.sh"), SUPERVISOR, { mode: 0o755 });
  const clock = { t: 10 * 60 * 60_000 };
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh, git: gitCli({ ...ENV_GIT }, clone),
    launch: (kind: Kind, cwd, _write, _calibration, input) => {
      launched.push(kind);
      if (kind === "supervisor") supervisorInput = input;
      return { command: kind === "supervisor" ? join(root, "supervisor.sh") : "true", args: [], input, cwd, env: { ...ENV_GIT }, secrets: {} };
    },
    places: () => 2, supervisorEveryMs: 15 * 60_000, now: () => clock.t, log: (line) => lines.push(line),
  });
  // GitHub's REST, as the app calls it: the open issues of a label, their comments with an id and a trusted author, a label removed, a comment posted.
  const read: CallGitHub = async (path) => {
    const [route = "", query = ""] = path.split("?");
    if (route === "/repos/o/r/issues") {
      const label = decodeURIComponent(/(?:^|&)labels=([^&]+)/.exec(query)?.[1] ?? "");
      return { status: 200, data: Number(/(?:^|&)page=(\d+)/.exec(query)?.[1] ?? 1) > 1 ? [] : [...fake.issues.values()].filter((one) => !one.closed && one.labels.includes(label)).map((one) => ({ number: one.number, title: one.title, html_url: `https://github.com/o/r/issues/${one.number}`, created_at: "2026-12-18T09:00:00Z", labels: one.labels.map((name) => ({ name })) })) };
    }
    const comments = /^\/repos\/o\/r\/issues\/(\d+)\/comments$/.exec(route);
    if (comments !== null) return { status: 200, data: Number(/(?:^|&)page=(\d+)/.exec(query)?.[1] ?? 1) > 1 ? [] : (fake.issues.get(Number(comments[1])) as FakeIssue).comments.map((body, i) => ({ id: i + 1, body, author_association: "OWNER", created_at: "2026-12-18T10:07:00Z" })) };
    return { status: 404, data: null };
  };
  const client = {
    lire: read,
    ecrire: async (method: string, path: string, body?: unknown) => {
      if (method === "POST" && path === `/repos/o/r/issues/${issue}/comments`) return (ticket.comments.push((body as { body: string }).body), { status: 201, data: { id: ticket.comments.length } });
      if (method === "DELETE" && path === `/repos/o/r/issues/${issue}/labels/${encodeURIComponent("parked:chef")}`) return (ticket.labels = ticket.labels.filter((one) => one !== "parked:chef"), { status: 200, data: null });
      return { status: 404, data: null };
    },
  } as Parameters<typeof answerOnGithub>[0]["client"];
  const todo = async () => {
    const seen = await readWhatAwaitingTheChef({ depot: "o/r", appeler: read });
    assert.ok(seen.lue, JSON.stringify(seen));
    return seen.attentes.find((one) => one.ticket === issue);
  };
  return { issue, ticket, kitchen, clock, launched, lines, supervisorInput: () => supervisorInput, todo, client };
}

test("replay of #30: within one supervisor pass after the second refusal, the chef's Todo shows a card naming the guard, who can act, the gesture, the defect and its fix, without the chef asking (#6059, 1 and 2)", async () => {
  const { ticket, kitchen, launched, lines, supervisorInput, todo } = replay();
  assert.equal(await todo(), undefined, "before the supervisor's pass, nothing awaits the chef: that is the defect");
  await turnsUntil(() => ticket.labels.includes("parked:chef"), () => kitchen.turn(), 50);
  assert.deepEqual(launched, ["supervisor"], `one supervisor pass, no cook\n${lines.join("\n")}`);
  // The supervisor read the defect already filed and the pull request that fixes it.
  assert.match(supervisorInput(), /benomite\/brigade#6057 \[ouvert\] A cook cannot write a file under \.claude\/ that the chef authorized — sa réparation : PR #6058/);
  assert.ok(!ticket.labels.includes("parked"), "parked for the chef, no longer for the supervisor");
  const card = await todo();
  assert.ok(card?.chef !== undefined, "the card is in the chef's Todo");
  const text = card.chef.texte;
  assert.match(text.split("\n")[0] as string, /Parked for the chef: the kitchen cannot unblock it: the kitchen's guard refuses a cook any write of \.claude\/brigade\/worktree-setup\.sh/);
  assert.match(text, /^Who can act: the second, or you$/m);
  assert.match(text, /^What to do: the second can take this ticket and write the file, or you can write it on the ticket's branch$/m);
  assert.match(text, /^Kitchen defect: https:\/\/github\.com\/benomite\/brigade\/issues\/6057; its fix waits for its merge: https:\/\/github\.com\/benomite\/brigade\/pull\/6058$/m);
  assert.match(card.ligne, /the kitchen cannot unblock it/);
});

test("the chef's answer in words to a blocked card sends no cook to the same wall: the kitchen says so on a new card; the supervisor's unpark, once the cause is gone, lets a cook take it (#6059, 3)", async () => {
  const { issue, ticket, kitchen, clock, launched, lines, todo, client } = replay();
  await turnsUntil(() => ticket.labels.includes("parked:chef"), () => kitchen.turn(), 50);
  const card = await todo();
  const sent = await answerOnGithub({ depot: "o/r", ticket: issue, chef: card?.chef, reponse: { question: shapeOfChef(card?.chef?.texte ?? "").question, texte: "I authorize the cook to write .claude/brigade/worktree-setup.sh" }, client });
  assert.ok("repondue" in sent, JSON.stringify(sent));
  assert.ok(!ticket.labels.includes("parked:chef"), "the app's answer took the card off");
  await kitchen.turn();
  assert.deepEqual(launched, ["supervisor"], `no cook after the chef's answer\n${lines.join("\n")}`);
  assert.ok(ticket.labels.includes("parked:chef"), "the card is back in the chef's Todo");
  assert.match(ticket.comments.at(-1) ?? "", /^Parked for the chef: your answer cannot lift what blocks it, so no cook takes it again; the kitchen cannot unblock it: the kitchen's guard refuses/);
  assert.match(ticket.comments.at(-1) ?? "", /^What to do: the second can take this ticket/m);
  assert.ok(lines.includes(`#${issue} not taken: the chef's answer cannot lift what blocks it`), lines.join("\n"));
  assert.match((await todo())?.chef?.texte ?? "", /your answer cannot lift what blocks it/);
  // The fix merged, the supervisor unparks it: no answer follows the block, so a cook takes it.
  ticket.labels = ticket.labels.filter((one) => one !== "parked:chef");
  clock.t += 1; // no new supervisor pass
  await kitchen.turn();
  assert.deepEqual(launched, ["supervisor", "cook"], lines.join("\n"));
});

test("a ticket unblocked, then asked a new question by its cook: the chef's answer in words to that question is taken, and a cook takes the ticket; only the last request to the chef counts (#6059, 3)", async () => {
  const { issue, ticket, kitchen, launched, lines, todo, client } = replay();
  await turnsUntil(() => ticket.labels.includes("parked:chef"), () => kitchen.turn(), 50);
  // The fix merged, the supervisor unparks it; a cook then asks the chef an ordinary question.
  ticket.labels = ticket.labels.filter((one) => one !== "parked:chef");
  ticket.labels.push("parked:chef");
  ticket.comments.push("Parked for the chef by its cook: should the setup script also install the app's dependencies?");
  const card = await todo();
  assert.match(card?.chef?.texte ?? "", /^Parked for the chef by its cook: should the setup script/);
  const sent = await answerOnGithub({ depot: "o/r", ticket: issue, chef: card?.chef, reponse: { question: shapeOfChef(card?.chef?.texte ?? "").question, texte: "Yes, both" }, client });
  assert.ok("repondue" in sent, JSON.stringify(sent));
  await kitchen.turn();
  assert.deepEqual(launched, ["supervisor", "cook"], `the chef's answer is not swallowed under a block card\n${lines.join("\n")}`);
  assert.ok(!ticket.labels.includes("parked:chef"));
  assert.doesNotMatch(ticket.comments.join("\n"), /your answer cannot lift what blocks it/);
});

test("an answer that wrote files on the ticket's branch may have done the gesture: a cook takes the ticket; any other answer after a block keeps it from a cook (#6059, 3)", async () => {
  const block = "The kitchen's supervisor: Parked for the chef: the kitchen cannot unblock it: a guard\nWho can act: you\nWhat to do: write the file";
  const comments: string[] = [];
  const said: string[] = [];
  const act = { comments: async () => comments.map((body) => ({ author: "chef", body })), labels: async (n: number, add: string[], remove: string[] = []) => void said.push(`labels #${n} +${add.join(",")} -${remove.join(",")}`), comment: async (n: number, body: string) => void said.push(`comment #${n}: ${body.split("\n")[0]}`) } as unknown as Gestures;
  comments.push(block, commentOfAnswer("resume", "done", { branch: "cook/1", commit: "abc", paths: [".claude/brigade/worktree-setup.sh"] }));
  assert.equal(await answeredBlock(act, 1), false, "files written: taken");
  comments.splice(0, comments.length, "Parked for the chef: which colour?", commentOfAnswer("resume", "blue"));
  assert.equal(await answeredBlock(act, 1), false, "no block: an ordinary question's answer is taken");
  comments.splice(0, comments.length, block);
  assert.equal(await answeredBlock(act, 1), false, "unparked by the supervisor, no answer: taken");
  comments.push("The kitchen's supervisor: Parked for the chef: which colour?", commentOfAnswer("resume", "blue"));
  assert.equal(await answeredBlock(act, 1), false, "a newer question after the block: its answer is taken");
  assert.deepEqual(said, []);
  comments.splice(0, comments.length, block, commentOfAnswer("resume", "go ahead"));
  assert.equal(await answeredBlock(act, 1), true);
  assert.deepEqual(said, ["labels #1 +parked:chef -parked", "comment #1: Parked for the chef: your answer cannot lift what blocks it, so no cook takes it again; the kitchen cannot unblock it: a guard"]);
});

test("the supervisor's prompt sends a ticket the kitchen cannot unblock to the chef's card by `blocked`, in the pass where it sees it, and never asks the chef an answer a guard ignores (#6059)", () => {
  const prompt = readFileSync(new URL("../../../agents/kitchen/supervisor.md", import.meta.url), "utf8");
  assert.match(prompt, /Un ticket que la cuisine ne peut pas débloquer elle-même/);
  assert.match(prompt, /Dans la passe même où tu le vois, sans attendre que le chef demande, ton geste `blocked`/);
  assert.match(prompt, /Tu ne demandes jamais au chef, par `chef`, une réponse qui ne peut pas lever la cause/);
  assert.match(prompt, /\{"blocked": 129, "cause": "…", "who": "…", "gesture": "…", "defect": 6057, "fix": 6058\}/);
});

test("the supervisor reads a blocked ticket's last word among the parked ones, so it puts it back on the rail once the cause is gone; an ordinary question or a merge waiting for the chef is not read (#6059)", async () => {
  const last: Record<number, string> = { 1: "The kitchen's supervisor: Parked for the chef: the kitchen cannot unblock it: a guard", 2: "Parked for the chef by its cook: which colour?", 3: "The pass approves PR #9, but it touches a risk zone", 4: "Parked for the supervisor: refused 3 times. Last reason: red" };
  const read: number[] = [];
  const act = { comments: async (n: number) => (read.push(n), [{ author: "chef", body: last[n] as string }]), baseFacts: async () => "main" } as unknown as Gestures;
  const issue = (number: number, labels: string[]) => ({ number, title: "t", labels, trusted: true, dependsOn: [] });
  const { parked } = await mainFacts(act, "main", [issue(1, ["fire", "parked:chef"]), issue(2, ["parked:chef"]), issue(3, ["parked:chef", "approved"]), issue(4, ["parked"])]);
  assert.deepEqual(parked, [`#1: ${last[1]}`, `#4: ${last[4]}`]);
  assert.deepEqual(read.sort(), [1, 2, 4], "a merge waiting for the chef costs no read");
});

test("only the supervisor blocks a ticket, with a cause, who can act and a gesture, never on a pull request waiting for the chef's merge (#6059)", async () => {
  const done: string[] = [];
  const act = { labels: async (n: number, add: string[], remove: string[] = []) => void done.push(`labels #${n} +${add.join(",")} -${remove.join(",")}`), comment: async (n: number, body: string) => void done.push(`comment #${n}: ${body}`) } as unknown as Gestures;
  const issue = (number: number, labels: string[]): [number, Issue] => [number, { number, title: "t", labels, trusted: true, dependsOn: [] }];
  const issues = new Map([issue(5, ["parked"]), issue(6, ["parked:chef", "approved"])]);
  const gesture = { cause: "a CI that gives no run", who: "you", gesture: "start its run on GitHub" };
  await applyAgentActions([{ blocked: 5, ...gesture }], { act, issues, log: () => {}, who: "manager" });
  await applyAgentActions([{ blocked: 6, ...gesture }, { blocked: 5, ...gesture, who: " " }, { blocked: 5, ...gesture }], { act, issues, log: () => {}, who: "supervisor", brigade: "o/brigade" });
  assert.deepEqual(done, ["labels #5 +parked:chef -parked", "comment #5: The kitchen's supervisor: Parked for the chef: the kitchen cannot unblock it: a CI that gives no run\nWho can act: you\nWhat to do: start its run on GitHub\nAn answer in words cannot lift it: no cook takes it again before the cause is gone; then the supervisor puts it back on the rail."]);
});
