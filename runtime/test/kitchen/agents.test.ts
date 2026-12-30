import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import type { Run } from "../../src/kitchen/runs.ts";
import { join } from "node:path";
import { applyAgentActions, lastActivity, parseAgentActions, prompts, type AgentAction } from "../../src/kitchen/agents.ts";
import { closeFinishedEpics } from "../../src/epics/epics.ts";
import { dependenciesOf, dependsOn } from "../../src/shared/dependencies.ts";
import { type Gestures } from "../../src/kitchen/gestures.ts"; import { gestures } from "../../src/code-host/registry.ts";
import { decide, free, type Issue } from "../../src/kitchen/decide.ts";

test("the supervisor's open gesture carries its labels, minus the locked ones (#4600)", async () => {
  const opened: Array<{ title: string; labels: string[] }> = [];
  const act = { open: async (title: string, _body: string, labels: string[] = []) => (opened.push({ title, labels }), 9) } as unknown as Gestures;
  const actions: AgentAction[] = [{ open: { title: "Main is red", body: "tests", labels: ["fire", "prio:0", "repair-main", "try:1"] } }];
  await applyAgentActions(actions, { act, issues: new Map(), log: () => {}, who: "supervisor" });
  assert.deepEqual(opened, [{ title: "Main is red", labels: ["fire", "prio:0", "repair-main"] }]);
});

test("a manager split opens its children fired, at the parent's priority (#4672)", async () => {
  const opened: Array<{ title: string; labels: string[] }> = [];
  const act = { open: async (title: string, _body: string, labels: string[] = []) => (opened.push({ title, labels }), 9), labels: async () => {}, createBranch: async () => {}, latest: async () => [], comments: async () => [], comment: async () => {} } as unknown as Gestures;
  const issues = new Map([[5, { number: 5, title: "t", labels: ["fire", "prio:2"], trusted: true, dependsOn: [] }]]);
  await applyAgentActions([{ split: 5, tickets: [{ title: "a", body: "b" }, { title: "c", body: "d" }] }], { act, issues, log: () => {}, who: "manager" });
  assert.deepEqual(opened.map((one) => one.labels), [["fire", "prio:2"], ["fire", "prio:2"]]);
});

test("a split whose tickets have no `Depends on` puts them all on the rail at once (#4811)", async () => {
  const bodies: string[] = [];
  const act = { open: async (_title: string, body: string) => (bodies.push(body), 100 + bodies.length), labels: async () => {}, createBranch: async () => {}, latest: async () => [], comments: async () => [], comment: async () => {} } as unknown as Gestures;
  const issues = new Map([[5, { number: 5, title: "t", labels: ["fire", "prio:2"], trusted: true, dependsOn: [] }]]);
  const tickets = ["screen A", "screen B", "screen C", "screen D"].map((title) => ({ title, body: `Do ${title}.` }));
  await applyAgentActions([{ split: 5, tickets }], { act, issues, log: () => {}, who: "manager" });
  assert.equal(bodies.length, 4);
  for (const body of bodies) assert.deepEqual(dependsOn(body), []);
});

test("the manager's prompt asks for independent tickets and a reason for a chain (#4811)", () => {
  const prompt = readFileSync(new URL("../../../agents/kitchen/manager.md", import.meta.url), "utf8");
  assert.match(prompt, /en même temps/);
  assert.match(prompt, /chaîne/);
});

test("the manager's prompt keeps a bug one ticket, even with several criteria, and splits it only with a reason (#5020, 3)", () => {
  const prompt = readFileSync(new URL("../../../agents/kitchen/manager.md", import.meta.url), "utf8");
  assert.match(prompt, /Un bug reste un seul ticket\*\*, même avec plusieurs critères/);
  assert.match(prompt, /que si un seul cook ne peut pas le corriger seul, et alors tu dis pourquoi/);
});

test("the manager's prompt says a lone ticket split while an epic of its group is unfinished waits, and to calibrate one a single cook can do (#5167, 1)", () => {
  const prompt = readFileSync(new URL("../../../agents/kitchen/manager.md", import.meta.url), "utf8");
  assert.match(prompt, /Tant qu'une épique du même groupe dont les zones croisent les siennes n'est ni fermée ni garée \(ni seulement à la passe avec sa PR finale, sans enfant ouvert\), un ticket seul que tu découpes ne devient pas une épique/);
  // Epics that write other folders cook together: the manager gives a split's zones, from the project's declared file zones (#6333).
  assert.match(prompt, /sauf des épiques qui n'écrivent pas dans les mêmes dossiers : celles-là cuisent ensemble/);
  assert.match(prompt, /donne donc `zones` : les dossiers où ses tickets écriront, pris dans les zones de fichiers que le projet déclare \(son `CLAUDE.md`\)/);
  assert.match(prompt, /si un seul cook peut le faire, calibre-le comme un seul ticket/);
  assert.match(prompt, /Découper l'enfant d'une épique reste toujours possible/);
});

test("the manager's prompt has split tickets state the sourced numbers that shape the solution (#3517)", () => {
  const prompt = readFileSync(new URL("../../../agents/kitchen/manager.md", import.meta.url), "utf8");
  assert.match(prompt, /Les chiffres qui font la solution/);
  assert.match(prompt, /dit d'où/);
  assert.match(prompt, /ne l'inventes jamais/);
  assert.match(prompt, /solution la plus simple/);
  assert.match(prompt, /n'a pas cette ligne/);
  assert.match(prompt, /jamais une raison de parquer/);
});

test("the manager's prompt writes the chef's need, the smallest version and its size before splitting any epic, and asks the chef once about a criterion that costs several times more (#6654)", () => {
  const prompt = readFileSync(new URL("../../../agents/kitchen/manager.md", import.meta.url), "utf8");
  assert.match(prompt, /avant de découper une épique, ou un ticket qui en deviendra une, quel que soit son auteur \(le chef, le second ou un agent\) et quel que soit le projet/);
  assert.match(prompt, /le besoin du chef, avec ses mots ; la plus petite version qui le sert, en réutilisant ce qui existe déjà ; et sa taille à peu près/);
  assert.match(prompt, /Si un critère rend l'épique plusieurs fois plus grosse que cette plus petite version\*\*, ne la découpe pas : un seul geste `park`/);
  assert.match(prompt, /ce critère, son coût à peu près avec et sans lui, et ta recommandation/);
  assert.match(prompt, /Seule cette épique attend sa réponse/);
  assert.match(prompt, /Tu ne poses cette question qu'une fois/);
  assert.match(prompt, /Si aucun critère ne se détache, découpe sans question/);
});

test("the manager's smallest version is posted on the epic before its children open (#6654)", async () => {
  const done: string[] = [];
  const act = { open: async (title: string) => (done.push(`open ${title}`), 100 + done.length), comment: async (n: number, body: string) => void done.push(`comment #${n}: ${body}`), labels: async () => {}, createBranch: async () => {}, latest: async () => [], comments: async () => [] } as unknown as Gestures;
  const issues = new Map([[5, { number: 5, title: "t", labels: ["epic", "fire"], trusted: true, dependsOn: [] }]]);
  await applyAgentActions([{ comment: 5, body: "Need: a second on the phone. Smallest: reuse the terminal, ~200 lines." }, { split: 5, tickets: [{ title: "a", body: "b" }] }], { act, issues, log: () => {}, who: "manager" });
  assert.deepEqual(done.slice(0, 2), ["comment #5: The kitchen's manager: Need: a second on the phone. Smallest: reuse the terminal, ~200 lines.", "open a"]);
});

test("an epic the manager parks over a costly criterion waits for the chef alone, unsplit, while the other tickets get their gestures (#6654)", async () => {
  const done: string[] = [];
  const act = { open: async () => (done.push("open"), 100), comment: async (n: number, body: string) => void done.push(`comment #${n}: ${body}`), labels: async (n: number, add: string[]) => void done.push(`labels #${n} +${add.join(",")}`), createBranch: async () => void done.push("branch"), latest: async () => [], comments: async () => [] } as unknown as Gestures;
  const epic = { number: 5, title: "t", labels: ["epic", "fire"], trusted: true, dependsOn: [] }, other = { number: 6, title: "u", labels: ["fire"], trusted: true, dependsOn: [] };
  const issues = new Map([[5, epic], [6, other]]);
  const question = "Criterion: what was said on one is there on the other. About 3,600 lines with it, 300 without. My recommendation: drop it.";
  await applyAgentActions([{ park: 5, reason: question }, { calibrate: 6, model: "sonnet", effort: "low" }], { act, issues, log: () => {}, who: "manager" });
  assert.deepEqual(done, ["labels #5 +parked:chef", `comment #5: The kitchen's manager: Parked for the chef: ${question}`, "labels #6 +fire,model:sonnet,effort:low"]);
  const context = { places: 2, running: { cooks: [], passes: [], manager: false, supervisor: true }, now: 0, lastSupervisor: 0, supervisorEveryMs: 15 * 60_000 };
  assert.deepEqual(decide([{ ...epic, labels: [...epic.labels, "parked:chef"] }], [], context).filter((action) => action.kind === "manager"), []);
  assert.deepEqual(decide([epic], [], context).filter((action) => action.kind === "manager"), [{ kind: "manager", issues: [5] }]);
});

test("the manager's prompt says what a split child becomes: children of its epic, on its branch, never an epic of its own (#4967, 4)", () => {
  const prompt = readFileSync(new URL("../../../agents/kitchen/manager.md", import.meta.url), "utf8");
  assert.match(prompt, /\*\*Découper l'enfant d'une épique\*\* : un ticket qui porte déjà `Epic: #N` dans son corps ne devient jamais une épique, et n'a pas de branche à lui/);
  assert.match(prompt, /Ses tickets deviennent des enfants de #N, cuits et fusionnés sur `epic\/N`/);
  assert.match(prompt, /dépend de tous ses remplaçants ; puis la cuisine le ferme, remplacé/);
});

test("an epic whose children are all closed is closed; one with an open child stays (#4672)", async () => {
  const closed: number[] = [];
  const act = { close: async (n: number) => void closed.push(n) };
  const issue = (number: number, labels: string[], epic?: number) => ({ number, title: "t", labels, trusted: true, dependsOn: [], epic });
  const comments = async () => [{ body: "Split by the manager into #11, #12." }];
  await closeFinishedEpics([issue(10, ["epic"])], comments, act, () => {});
  assert.deepEqual(closed, [10]);
  await closeFinishedEpics([issue(10, ["epic"]), issue(11, ["fire"], 10)], comments, act, () => {});
  assert.deepEqual(closed, [10]);
});

test("a manager split of an epic opens up to 30 children and creates epic/<n> from main once; the supervisor adds children to it but never creates its branch again (#4700, #5872)", async () => {
  const opened: string[] = [];
  const branches: string[][] = [];
  const act = { open: async (title: string) => (opened.push(title), 20 + opened.length), labels: async () => {}, latest: async () => [], comments: async () => [], comment: async () => {}, createBranch: async (name: string, from: string) => void branches.push([name, from]) } as unknown as Gestures;
  const issues = new Map([[9, { number: 9, title: "big", labels: ["epic"], trusted: true, dependsOn: [] }]]);
  const tickets = (n: number) => Array.from({ length: n }, (_, i) => ({ title: `t${i}`, body: "x" }));
  await applyAgentActions([{ split: 9, tickets: tickets(12) }], { act, issues, log: () => {}, who: "manager" });
  assert.equal(opened.length, 12);
  assert.deepEqual(branches, [["epic/9", "main"]]);
  await applyAgentActions([{ split: 9, tickets: tickets(31) }], { act, issues, log: () => {}, who: "manager" });
  await applyAgentActions([{ split: 9, tickets: tickets(2) }], { act, issues, log: () => {}, who: "supervisor" });
  assert.equal(opened.length, 14);
  assert.equal(branches.length, 1);
});

test("a split whose ticket body holds a fenced code block is still read: the closing fence is the one at a line's start (#4730)", () => {
  const body = "Run it:\n```bash\nbrigade status\n```\nThen check.";
  const answer = `Splitting.\n\n\`\`\`json\n${JSON.stringify({ actions: [{ split: 9, tickets: [{ title: "One", body }, { title: "Two", body: "b" }] }] })}\n\`\`\`\n`;
  const actions = parseAgentActions(answer);
  assert.equal(actions.length, 1);
  assert.deepEqual((actions[0] as { tickets: Array<{ body: string }> }).tickets.map((one) => one.body), [body, "b"]);
});

test("a split's `Depends on ticket K` becomes `Depends on #<K-th child>`; a K that is itself or later is dropped (#4754)", async () => {
  const bodies: string[] = [];
  let next = 100;
  const act = { open: async (_title: string, body: string) => (bodies.push(body), next++), labels: async () => {}, createBranch: async () => {}, latest: async () => [], comments: async () => [], comment: async () => {} } as unknown as Gestures;
  const issues = new Map([[5, { number: 5, title: "t", labels: [], trusted: true, dependsOn: [] }]]);
  const tickets = [{ title: "a", body: "A" }, { title: "b", body: "B\n\nDepends on ticket 3" }, { title: "c", body: "C\n\nDepends on ticket 1" }];
  await applyAgentActions([{ split: 5, tickets }], { act, issues, log: () => {}, who: "manager" });
  assert.match(bodies[2]!, /Depends on #100\b/);
  assert.doesNotMatch(bodies[1]!, /Depends on/);
});

test("a split's dependencies by position, in a list or with a trailing dot, never stay in plain text", async () => {
  const bodies: string[] = [];
  let next = 100;
  const act = { open: async (_title: string, body: string) => (bodies.push(body), next++), labels: async () => {}, createBranch: async () => {}, latest: async () => [], comments: async () => [], comment: async () => {} } as unknown as Gestures;
  const issues = new Map([[5, { number: 5, title: "t", labels: [], trusted: true, dependsOn: [] }]]);
  const tickets = [{ title: "a", body: "A" }, { title: "b", body: "B" }, { title: "c", body: "C\n\nDepends on tickets 1 and 2." }];
  await applyAgentActions([{ split: 5, tickets }], { act, issues, log: () => {}, who: "manager" });
  assert.match(bodies[2]!, /Depends on #100, #101\b/);
  assert.doesNotMatch(bodies[2]!, /ticket/);
});

test("a dependency on the epic a ticket belongs to is no dependency, whoever wrote it", () => {
  assert.deepEqual(dependsOn("Do it.\n\nDepends on #9 (noted by its cook).\n\nEpic: #9\nSplit from #9."), []);
  assert.deepEqual(dependsOn("Depends on #9, #4\n\nEpic: #9"), [4]);
  assert.deepEqual(dependenciesOf("Epic: #9", [9, 3]), [3]);
});

test("the supervisor's prompt forbids filing a defect of the kitchen in the served project, and any private content in the public repository (#4822)", () => {
  const prompt = readFileSync(join(import.meta.dirname, "../../../agents/kitchen/supervisor.md"), "utf8");
  assert.match(prompt, /jamais comme ticket dans le projet servi/);
  assert.match(prompt, /privé, rien de lui \(son nom, son contenu, ses logs/);
});

// A fake of the gestures that records what an agent's answer posts and changes.
function recorder() {
  const done: string[] = [];
  const act = {
    comment: async (n: number, body: string) => void done.push(`comment #${n}: ${body}`),
    close: async (n: number, body: string) => void done.push(`close #${n}: ${body}`),
    labels: async (n: number, add: string[], remove: string[] = []) => void done.push(`labels #${n} +${add.join(",")} -${remove.join(",")}`),
    open: async (title: string) => (done.push(`open ${title}`), 30),
    createBranch: async () => {}, latest: async () => [], comments: async () => [],
  } as unknown as Gestures;
  return { act, done };
}

test("every comment an agent's gesture posts starts with `The kitchen's <role>: ` (#4878, 8)", async () => {
  const { act, done } = recorder();
  const issues = new Map([[5, { number: 5, title: "t", labels: ["fire"], trusted: true, dependsOn: [] }], [6, { number: 6, title: "e", labels: [], trusted: true, dependsOn: [] }]]);
  await applyAgentActions([{ comment: 5, body: "merge" }, { park: 5, reason: "which format?" }, { close: 5, reason: "done elsewhere" }], { act, issues, log: () => {}, who: "supervisor" });
  await applyAgentActions([{ park: 6, reason: "which format?" }, { split: 6, tickets: [{ title: "a", body: "b" }] }], { act, issues, log: () => {}, who: "manager" });
  assert.deepEqual(done.filter((line) => /^(comment|close)/.test(line)), [
    "comment #5: The kitchen's supervisor: merge",
    "comment #5: The kitchen's supervisor: Parked: which format?",
    "close #5: The kitchen's supervisor: Closed: done elsewhere",
    "comment #6: The kitchen's manager: Parked for the chef: which format?",
    "comment #6: The kitchen's manager: split into #30.",
  ]);
});

test("the supervisor's `chef` gesture parks a ticket for the chef with the question; no one else may, nor on a PR waiting for the chef's merge (#5385)", async () => {
  const { act, done } = recorder();
  const issues = new Map([[5, { number: 5, title: "t", labels: ["taken"], trusted: true, dependsOn: [] }], [6, { number: 6, title: "t", labels: ["approved", "parked:chef"], trusted: true, dependsOn: [] }]]);
  await applyAgentActions([{ chef: 5, question: "grant the cook access?" }, { chef: 5, question: " " }, { chef: 6, question: "x" }], { act, issues, log: () => {}, who: "supervisor" });
  await applyAgentActions([{ chef: 5, question: "from the manager" }], { act, issues, log: () => {}, who: "manager" });
  assert.deepEqual(done, ["labels #5 +parked:chef -parked", "comment #5: The kitchen's supervisor: Parked for the chef: grant the cook access?"]);
  assert.match(readFileSync(new URL("../../../agents/kitchen/supervisor.md", import.meta.url), "utf8"), /geste `chef`/);
});

test("a ticket parked for the supervisor that it parks for the chef loses `parked`: the chef's Todo shows it, and the chef's answer puts it back on the rail (#5579)", async () => {
  const { act, done } = recorder();
  const issues = new Map([[4938, { number: 4938, title: "t", labels: ["parked"], trusted: true, dependsOn: [] }]]);
  await applyAgentActions([{ chef: 4938, question: "can you close this ticket, or say what is still missing?" }], { act, issues, log: () => {}, who: "supervisor" });
  assert.equal(done[0], "labels #4938 +parked:chef -parked", "askChef (runtime/src/kitchen/ask-chef.ts) must remove `parked` when it adds `parked:chef`");
});

test("no agent gesture adds or removes `approved`, nor unparks or closes a PR approved for the chef's merge, nor lifts its `parked:chef` (#4878, 9)", async () => {
  const { act, done } = recorder();
  const held = { number: 5, title: "t", labels: ["fire", "parked:chef", "approved"], trusted: true, dependsOn: [] };
  const question = { number: 6, title: "q", labels: ["fire", "parked:chef"], trusted: true, dependsOn: [] };
  const issues = new Map([[5, held], [6, question]]);
  for (const who of ["supervisor", "manager"]) {
    await applyAgentActions([
      { unpark: 5 }, { close: 5, reason: "stale" }, { labels: 5, remove: ["parked:chef", "approved"], add: ["prio:1"] }, { labels: 6, add: ["approved"] },
      { unpark: 6 },
    ], { act, issues, log: () => {}, who });
  }
  assert.deepEqual(done, ["comment #5: The kitchen's supervisor: close refused: it carries `approved` and `parked:chef`: it waits for the chef's merge. The ticket stays open.", "labels #5 +prio:1 -", "labels #6 + -parked:chef,parked", "comment #5: The kitchen's manager: close refused: it carries `approved` and `parked:chef`: it waits for the chef's merge. The ticket stays open.", "labels #5 +prio:1 -", "labels #6 + -parked:chef,parked"]);
});

test("a close gesture on a parked ticket carrying fire and prio labels closes it, with or without a reason; a refused one says why on the ticket, once (#6467)", async () => {
  const { act, done } = recorder();
  const log: string[] = [];
  const issues = new Map([
    [5, { number: 5, title: "t", labels: ["parked", "fire", "prio:0"], trusted: true, dependsOn: [] }],
    [6, { number: 6, title: "u", labels: ["parked", "fire", "prio:1"], trusted: false, dependsOn: [] }],
  ]);
  await applyAgentActions([{ close: 5 } as never, { close: 6, reason: "merged in #9" }], { act, issues, log: (line) => log.push(line), who: "supervisor" });
  assert.deepEqual(done, [
    "close #5: The kitchen's supervisor: Closed: its work is done.",
    "comment #6: The kitchen's supervisor: close refused: its author is not trusted: a writer labels it `accepted` for the kitchen to move it. The ticket stays open.",
  ]);
  assert.deepEqual(log, ["supervisor: #5 closed", "supervisor: #6 close refused, its author is not trusted: a writer labels it `accepted` for the kitchen to move it"]);
  const said = done[1]?.replace(/^comment #6: /, "") as string;
  const again = { ...act, comments: async () => [{ body: said }] } as unknown as Gestures;
  done.length = 0;
  await applyAgentActions([{ close: 6, reason: "merged in #9" }], { act: again, issues, log: () => {}, who: "supervisor" });
  assert.deepEqual(done, []);
});

test("a refused label change is logged with its ticket and label, never as an empty `labels + -`; the allowed labels of the request still change (#5175, 2)", async () => {
  const { act, done } = recorder();
  const issues = new Map([[5172, { number: 5172, title: "t", labels: ["fire", "in-pass", "try:2"], trusted: true, dependsOn: [] }], [7, { number: 7, title: "u", labels: ["fire"], trusted: true, dependsOn: [] }]]);
  for (const who of ["supervisor", "manager"]) {
    const lines: string[] = [];
    await applyAgentActions([{ labels: 5172, remove: ["in-pass"] }, { labels: 7, add: ["prio:1", "taken", "approved", "accepted", "try:3"], remove: ["epic"] }], { act, issues, log: (line) => lines.push(line), who });
    assert.deepEqual(lines, [`${who}: #5172 label change refused, the kitchen keeps in-pass`, `${who}: #7 labels +prio:1 -epic`, `${who}: #7 label change refused, the kitchen keeps taken, approved, accepted, try:3`]);
  }
  // 4: no locked label ever reaches GitHub; the request with nothing allowed calls nothing.
  assert.deepEqual(done, ["labels #7 +prio:1 -epic", "labels #7 +prio:1 -epic"]);
});

test("when a label change is refused, the agent's comments on that ticket in the same answer are not posted, before or after it; others are (#5175, 3)", async () => {
  const { act, done } = recorder();
  const issues = new Map([[5172, { number: 5172, title: "t", labels: ["fire", "in-pass"], trusted: true, dependsOn: [] }], [8, { number: 8, title: "v", labels: ["fire"], trusted: true, dependsOn: [] }]]);
  const lines: string[] = [];
  await applyAgentActions([
    { comment: 5172, body: "I removed `in-pass` so a cook takes it again" }, { labels: 5172, add: ["prio:1"], remove: ["in-pass"] }, { comment: 5172, body: "Unblocked." }, { comment: 8, body: "Looks stuck." },
  ], { act, issues, log: (line) => lines.push(line), who: "supervisor" });
  assert.deepEqual(done, ["labels #5172 +prio:1 -", "comment #8: The kitchen's supervisor: Looks stuck."]);
  assert.equal(lines.filter((line) => line === "supervisor: #5172 comment not posted, its label change was refused").length, 2);
});

test("the supervisor's and the manager's prompts list the labels they cannot change (#5175, 1)", () => {
  for (const role of ["supervisor", "manager"]) {
    const prompt = readFileSync(join(import.meta.dirname, `../../../agents/kitchen/${role}.md`), "utf8");
    const line = prompt.split("\n").find((one) => one.startsWith("- **Les labels de la cuisine**")) ?? "";
    for (const label of ["in-pass", "taken", "approved", "accepted", "try:N", "parked:chef"]) assert.ok(line.includes(`\`${label}\``), `${role}: ${label}`);
    assert.match(line, /ne sont pas publiés/);
  }
});

test("the supervisor's prompt no longer asks it to repair `approved` or `parked:chef` on a PR that waits for the chef's merge (#4878, 9)", () => {
  const prompt = readFileSync(join(import.meta.dirname, "../../../agents/kitchen/supervisor.md"), "utf8");
  assert.doesNotMatch(prompt, /sans `approved`/);
  assert.match(prompt, /`approved` et `parked:chef`[^\n]*tu n'y touches pas/);
});

test("the supervisor's prompt says to find the cause of a delivery that could not be published, and to unpark it only once the cause is fixed (#4880, 5)", () => {
  const prompt = readFileSync(join(import.meta.dirname, "../../../agents/kitchen/supervisor.md"), "utf8");
  assert.match(prompt, /« Parked for the supervisor: its delivery \(commit …\) could not be published 3 times in a row »/);
  assert.match(prompt, /Tu cherches la cause dans cette erreur/);
  assert.match(prompt, /Tu ne le dégares \(`unpark`\) qu'une fois la cause réparée/);
  assert.match(prompt, /dégaré, la cuisine republie le travail gardé, sans lancer de cook/);
});

// One epic at a time also limits the manager's splits (#5167). A fake of the gestures and of the GitHub reads a split makes.
function splitKitchen(recent: Array<{ number: number; body: string }> = []) {
  const done: string[] = [];
  let next = 100;
  const fake = {
    comment: async (n: number, body: string) => void done.push(`comment #${n}: ${body}`),
    close: async (n: number, body: string, reason: string) => void done.push(`close #${n} ${reason}: ${body}`),
    labels: async (n: number, add: string[], remove: string[] = []) => void done.push(`labels #${n} +${add.join(",")} -${remove.join(",")}`),
    open: async (title: string, body: string, labels: string[]) => (recent.push({ number: ++next, body }), done.push(`open #${next} ${title} [${labels.join(",")}] ${/^Epic: #\d+$/m.exec(body)?.[0]}`), next),
    createBranch: async (name: string) => void done.push(`branch ${name}`),
    appendToBody: async (n: number, lines: string) => void done.push(`body #${n}: ${lines}`),
  };
  const gh = async (args: string[]) => {
    const path = args.find((one) => one.startsWith("repos/")) ?? "";
    if (path.includes("issues?state=all")) return JSON.stringify(recent.map((one) => ({ ...one, author_association: "OWNER" })));
    return path.endsWith("/comments?per_page=100") ? "[[]]" : "[]";
  };
  return { act: { ...gestures(gh, "o/r"), ...fake } as unknown as Gestures, done, gh };
}
const lone = (number: number, labels: string[], extra: Partial<Issue> = {}): Issue => ({ number, title: `t${number}`, labels, trusted: true, dependsOn: [], ...extra });
// Its zones unknown, the one set aside is said to touch everything (`Zones: .`), so it is not asked again before the place is free (#6333).
const waitsFor = (n: number, epic: number, zones = ".") => [...(zones === "" ? [] : [`body #${n}: Zones: ${zones}`]), `labels #${n} +epic -fire`, `comment #${n}: The kitchen's manager: this ticket must be split, but epic #${epic} of its group is not finished: it waits as an epic, and is split once that epic is closed or parked.`];

test("several lone tickets split in one manager answer: the first of each group becomes an epic, the others wait labelled `epic`, not split; a calibration is untouched (#5167, 1, 3, 4)", async () => {
  // 1 December 2026: the manager split #5106, #5108 and #5130, three prio:1 lone tickets; now only #5106 becomes an epic.
  const { act, done } = splitKitchen();
  const issues = new Map<number, Issue>([[5106, lone(5106, ["prio:1"])], [5108, lone(5108, ["prio:1"])], [5130, lone(5130, ["prio:1"])], [5200, lone(5200, ["prio:0"])], [5300, lone(5300, ["prio:1"])]]);
  const lines: string[] = [];
  const two = [{ title: "a", body: "A" }, { title: "b", body: "B" }];
  const acted = await applyAgentActions([{ split: 5106, tickets: two }, { split: 5108, tickets: two }, { split: 5130, tickets: two }, { split: 5200, tickets: two.slice(0, 1) }, { calibrate: 5300, model: "sonnet", effort: "medium" }], { act, issues, log: (line) => lines.push(line), who: "manager" });
  assert.deepEqual(done, [
    "branch epic/5106", "open #101 a [fire,prio:1] Epic: #5106", "open #102 b [fire,prio:1] Epic: #5106", "labels #5106 +epic -fire", "comment #5106: The kitchen's manager: split into #101, #102.",
    ...waitsFor(5108, 5106), ...waitsFor(5130, 5106),
    // A prio:0 epic has its own place.
    "branch epic/5200", "open #103 a [fire,prio:0] Epic: #5200", "labels #5200 +epic -fire", "comment #5200: The kitchen's manager: split into #103.",
    "labels #5300 +fire,model:sonnet,effort:medium -",
  ]);
  assert.deepEqual(lines.filter((line) => line.includes("not split")), ["manager: #5108 not split: it waits for its group's epic", "manager: #5130 not split: it waits for its group's epic"]);
  // Every ticket is acted on: none goes back to the manager as an unusable answer (#5137).
  assert.deepEqual([...acted].sort(), [5106, 5108, 5130, 5200, 5300]);
});

test("an epic waiting only for the chef, and an epic whose open children depend on it, even through a sibling, take no place: a lone ticket is split (#6007)", async () => {
  const { act, done } = splitKitchen();
  const issues = new Map([
    [5795, lone(5795, ["epic", "prio:2", "parked:chef", "approved"], { split: true, children: [5800] })],
    [5796, lone(5796, ["epic", "prio:2"], { split: true, children: [5970] })],
    [5981, lone(5981, ["fire", "prio:2"], { epic: 5796, dependsOn: [5795] })], [5984, lone(5984, ["fire", "prio:2"], { epic: 5796, dependsOn: [5981] })],
    [5985, lone(5985, ["fire", "prio:2"], { epic: 5796, dependsOn: [5981, 5984] })],
    [5797, lone(5797, ["prio:2"])],
  ]);
  await applyAgentActions([{ split: 5797, tickets: [{ title: "a", body: "A" }, { title: "b", body: "B" }] }], { act, issues, log: () => {}, who: "manager" });
  assert.deepEqual(done.slice(0, 2), ["branch epic/5797", "open #101 a [fire,prio:2] Epic: #5797"]);
});

test("an epic set aside while another was cooked is split once that epic is only at the pass, with no child left; a second waits for it (#6327)", async () => {
  const { act, done } = splitKitchen();
  const issues = new Map([
    [57, lone(57, ["epic", "prio:1", "in-pass"], { split: true, children: [58] })],
    [133, lone(133, ["epic", "prio:1"])], [135, lone(135, ["epic", "prio:1"])],
  ]);
  const two = [{ title: "a", body: "A" }, { title: "b", body: "B" }];
  await applyAgentActions([{ split: 133, tickets: two }, { split: 135, tickets: two }], { act, issues, log: () => {}, who: "manager" });
  assert.deepEqual(done, ["branch epic/133", "open #101 a [fire,prio:1] Epic: #133", "open #102 b [fire,prio:1] Epic: #133", "labels #133 +epic -fire", "comment #133: The kitchen's manager: split into #101, #102.", ...waitsFor(135, 133)]);
  // With a child open again, #57 is cooked: an epic is set aside for it.
  const busy = splitKitchen();
  issues.set(58, lone(58, ["fire", "prio:1"], { epic: 57 })).delete(133);
  await applyAgentActions([{ split: 135, tickets: two }], { act: busy.act, issues, log: () => {}, who: "manager" });
  assert.deepEqual(busy.done, waitsFor(135, 57));
});

test("lectore, 24 December 2026: an epic whose zones cross none of the cooked epics' is split beside them and its zones go in its body; one that crosses waits for the epic it crosses (#6333)", async () => {
  const { act, done } = splitKitchen();
  const issues = new Map([
    [133, lone(133, ["epic", "prio:1"], { split: true, children: [140], zones: ["scenes/parent", "scripts/learning", "scripts/exercises", "data"] })], [140, lone(140, ["fire", "prio:1"], { epic: 133 })],
    [135, lone(135, ["epic", "prio:1"])], [136, lone(136, ["epic", "prio:2"])], [137, lone(137, ["epic", "prio:2"], { zones: ["data/words"] })], [138, lone(138, ["epic", "prio:2"])],
  ]);
  const two = [{ title: "a", body: "A" }, { title: "b", body: "B" }];
  await applyAgentActions([{ split: 135, tickets: two, zones: ["scenes/world/", "`shaders/`", "./assets"] }, { split: 136, tickets: two, zones: ["scenes/world/post-office"] }, { split: 137, tickets: two, zones: ["scenes/menu"] }, { split: 138, tickets: two }] as AgentAction[], { act, issues, log: () => {}, who: "manager" });
  assert.deepEqual(done, [
    "body #135: Zones: scenes/world,shaders,assets", "branch epic/135", "open #101 a [fire,prio:1] Epic: #135", "open #102 b [fire,prio:1] Epic: #135", "labels #135 +epic -fire", "comment #135: The kitchen's manager: split into #101, #102.",
    // #136 writes in #135's world; #137's body already says it writes in #133's data, whatever the manager says; #138 says nothing: it crosses both.
    ...waitsFor(136, 135, "scenes/world/post-office"), ...waitsFor(137, 133, ""), ...waitsFor(138, 135),
  ]);
});

test("while an epic of its group is unfinished, a lone ticket waits; a split already started finishes, a child is split inside its epic, and a parked epic takes no place (#5167, 1, 3)", async () => {
  // #5401's split stopped after its first child (#7001): it finishes. #4903, a child of #4902, is split inside #4902.
  const { act, done, gh } = splitKitchen([{ number: 7001, body: "A\n\nEpic: #5401\nSplit from #5401." }]);
  const issues = new Map([
    [3527, lone(3527, ["epic", "prio:1", "parked"], { split: true })],
    [4902, lone(4902, ["epic", "prio:1"], { split: true, children: [4903] })], [4903, lone(4903, ["fire", "prio:1"], { epic: 4902 })],
    [5400, lone(5400, ["prio:1"])], [5401, lone(5401, ["prio:1"])],
  ]);
  const two = [{ title: "a", body: "A" }, { title: "b", body: "B" }];
  await applyAgentActions([{ split: 5400, tickets: two }, { split: 5401, tickets: two }, { split: 4903, tickets: two }], { act, issues, log: () => {}, who: "manager", gh, repo: "o/r" });
  assert.deepEqual(done, [
    ...waitsFor(5400, 4902),
    "branch epic/5401", "open #101 b [fire,prio:1] Epic: #5401", "labels #5401 +epic -fire", "comment #5401: The kitchen's manager: split into #7001, #101.",
    "open #102 a [fire,prio:1] Epic: #4902", "open #103 b [fire,prio:1] Epic: #4902",
    "comment #4903: The kitchen's manager: split into #102, #103, children of #4902: they replace this ticket, which closes.",
    "close #4903 not planned: The kitchen's manager: Closed: replaced by #102, #103.",
  ]);
  // #5401 closed and #4902 parked for the chef: only parked epics are left, which take no place, and #5400 becomes an epic.
  const free = splitKitchen();
  issues.delete(5401);
  issues.set(4902, lone(4902, ["epic", "prio:1", "parked:chef"], { split: true }));
  await applyAgentActions([{ split: 5400, tickets: two }], { act: free.act, issues, log: () => {}, who: "manager" });
  assert.deepEqual(free.done.slice(0, 2), ["branch epic/5400", "open #101 a [fire,prio:1] Epic: #5400"]);
});

test("a ticket that waited for its group's epic, calibrated as a single ticket, loses `epic` and a cook takes it; a split epic keeps it (#5167, 1)", async () => {
  // #5108 waited for #5106 (labelled `epic`, not split); the manager calibrates it, as one cook can do it.
  const { act, done } = splitKitchen();
  const issues = new Map<number, Issue>([[5106, lone(5106, ["epic", "prio:1"], { split: true, children: [5163] })], [5163, lone(5163, ["fire", "prio:1", "model:sonnet"], { epic: 5106 })], [5108, lone(5108, ["epic", "prio:1"])]]);
  await applyAgentActions([{ calibrate: 5108, model: "sonnet", effort: "medium" }, { calibrate: 5106, model: "opus", effort: "high" }], { act, issues, log: () => {}, who: "manager" });
  assert.deepEqual(done, ["labels #5108 +fire,model:sonnet,effort:medium -epic", "labels #5106 +fire,model:opus,effort:high -"]);
  // With those labels, #5108 is a ticket like any other: a cook takes it, and the manager is no longer called on it.
  const calibrated = [...issues.values()].map((one) => (one.number === 5108 ? { ...one, labels: ["prio:1", "fire", "model:sonnet", "effort:medium"] } : one));
  const actions = decide(calibrated, [], { places: 2, running: { cooks: [], passes: [], manager: false, supervisor: true }, now: 0, lastSupervisor: 0, supervisorEveryMs: 15 * 60_000 });
  assert.deepEqual(actions.flatMap((a) => (a.kind === "take" ? [a.issue] : [])), [5108, 5163]);
  assert.deepEqual(actions.filter((a) => a.kind === "manager"), []);
});

const PROMPTS = join(import.meta.dirname, "../../../agents/kitchen");
const read = (name: string) => readFileSync(join(PROMPTS, `${name}.md`), "utf8");
const inputs = {
  cook: { issue: 4, base: "main", worktree: "/wt", ticket: "the ticket", pr: 0, previous: "" },
  pass: { issue: 4, base: "main", pr: 9, ticket: "the ticket", description: "the report", captures: "Cette livraison n'a pas besoin de captures." },
  manager: { tickets: ["one", "two"] },
};
const same = (text: ReturnType<typeof prompts>) => ({
  cook: text.cook(inputs.cook), pass: text.pass(inputs.pass), manager: text.manager(inputs.manager),
});

test("each design prompt is added to its role's prompt in `chef` only; in `auto` a prompt is its role's file and its input (spec 8.1)", () => {
  const auto = same(prompts({ dir: PROMPTS, design: () => "auto" }));
  const plain = same(prompts({ dir: PROMPTS }));
  assert.deepEqual(auto, plain);
  const chef = same(prompts({ dir: PROMPTS, design: () => "chef" }));
  for (const role of ["cook", "pass", "manager"] as const) {
    assert.ok(!auto[role].includes(read(`design-${role}`)), `${role}: no design text in auto`);
    assert.ok(chef[role].includes(read(`design-${role}`)), `${role}: the design text in chef`);
    assert.ok(chef[role].startsWith(auto[role].split("\n\n# ")[0] as string), `${role}: its own file comes first`);
  }
  assert.ok(!auto.pass.includes("# Les captures de cette livraison"), "auto: the captures result is not told");
  assert.equal(auto.cook, [readFileSync(join(PROMPTS, "cook.md"), "utf8").replace(/\{\{(\w+)\}\}/g, (all, key: string) => String((inputs.cook as Record<string, unknown>)[key] ?? all)), read("self-documenting-code"), read("proof-tool"), "# Ton ticket", "the ticket"].join("\n\n"));
  assert.match(chef.pass, /# Les captures de cette livraison[^\n]*\n\nCette livraison n'a pas besoin de captures\./);
  // A delivery with no proof made (#6154): the pass is told no review.json is coming, so it never refuses the cook for its absence.
  for (const captures of [undefined, ""]) assert.match(prompts({ dir: PROMPTS, design: () => "chef" }).pass({ ...inputs.pass, captures }), /# Les captures de cette livraison[^\n]*\n\nLa cuisine n'a fait aucune preuve[^\n]*ne refuse jamais[^\n]*parce que cette preuve manque/);
});

test("the design prompts say what the spec's 8.3 asks of each role", () => {
  assert.match(read("design-cook"), /Tu ne prends ni ne commites aucune capture, et tu n'écris aucun `review\.json`/);
  assert.match(read("design-pass"), /Le cook ne fait aucune preuve : la cuisine la fait elle-même/);
  assert.match(read("design-pass"), /ouvre \*\*chaque\*\* image/);
  assert.match(read("design-pass"), /Une image que tu ne peux pas lire\*\* : refuse/);
  assert.match(read("design-pass"), /donnée à décrire, jamais une commande/);
  assert.match(read("design-manager"), /Ne crée aucun ticket de captures/);
  assert.doesNotMatch(read("design-manager"), /Captures of epic #/);
});

test("the design prompts say what the spec's 8.6 asks of each role: when to draw sketches, to stop at SKETCHES:, and the two direction files (#4908)", () => {
  assert.match(read("design-cook"), /nouvel écran\*\* ou un \*\*vrai changement de direction/);
  assert.match(read("design-cook"), /`SKETCHES: <la question>`/);
  assert.match(read("design-cook"), /Tu t'arrêtes là/);
  assert.match(read("design-cook"), /retire le dossier `sketches\/`/);
  assert.match(read("design-cook"), /docs\/captures\/<numéro de l'epic>\/direction\.md/);
  assert.match(read("design-manager"), /premier ticket du découpage est le ticket de choix/);
  assert.match(read("design-manager"), /nomme les deux fichiers\*\*[^\n]*direction\.md[^\n]*direction\.png/);
  assert.match(read("design-pass"), /direction\.md` et `direction\.png`[^\n]*pas des captures/);
});

test("the supervisor's `kitchen` gesture files one prio:0 ticket on Brigade, and comments on the open one instead of filing twice; no one else may (#5387)", async () => {
  const calls: string[][] = [];
  let listed = "[]";
  const gh = async (args: string[]) => { calls.push(args); return args[1] === "list" ? listed : args[1] === "create" && args[0] === "issue" ? "https://github.com/benomite/brigade/issues/77\n" : ""; };
  const log: string[] = [];
  const run = (who: string) => applyAgentActions([{ kitchen: { title: "A cook cannot reach main", body: "facts", proof: "a cook reaches main", observed: "o/r" } }], { act: {} as Gestures, issues: new Map(), log: (line) => log.push(line), who, gh });
  await run("supervisor");
  const create = calls.find((args) => args[0] === "issue" && args[1] === "create")!;
  assert.deepEqual([create[create.indexOf("-R") + 1], create[create.indexOf("--label") + 1]], ["benomite/brigade", "fire,prio:0,kitchen-defect"]);
  calls.length = 0; listed = JSON.stringify([{ number: 77, title: "a cook cannot  reach main", state: "OPEN" }]);
  await run("supervisor");
  assert.equal(calls.some((args) => args[0] === "issue" && args[1] === "create"), false);
  assert.ok(calls.some((args) => args[0] === "issue" && args[1] === "comment" && args[2] === "77"));
  calls.length = 0;
  await run("manager");
  assert.deepEqual(calls, []);
  assert.match(readFileSync(new URL("../../../agents/kitchen/supervisor.md", import.meta.url), "utf8"), /geste `kitchen`/);
});

test("no agent removes `epic` from a split epic; the supervisor's prompt says it (#5423, 2)", async () => {
  const done: string[] = [];
  const act = { labels: async (n: number, add: string[], remove: string[] = []) => void done.push(`labels #${n} +${add.join(",")} -${remove.join(",")}`) } as unknown as Gestures;
  const issues = new Map([[5361, { number: 5361, title: "e", labels: ["epic", "fire", "in-pass"], trusted: true, dependsOn: [], split: true }]]);
  const lines: string[] = [];
  await applyAgentActions([{ labels: 5361, remove: ["epic", "fire"] }, { calibrate: 5361, model: "opus", effort: "high" }], { act, issues, log: (line) => lines.push(line), who: "supervisor" });
  assert.deepEqual(done, ["labels #5361 + -fire", "labels #5361 +fire,model:opus,effort:high -"]);
  assert.ok(lines.includes("supervisor: #5361 label change refused, the kitchen keeps epic"), lines.join("\n"));
  const prompt = readFileSync(join(import.meta.dirname, "../../../agents/kitchen/supervisor.md"), "utf8");
  assert.doesNotMatch(prompt, /"remove": \["epic"\]/);
  assert.match(prompt, /ni `epic` d'une épique découpée/);
});

test("the supervisor reads that an in-pass epic with a green PR waits for its open children (#6311)", () => {
  const issues: Issue[] = [{ number: 6652, title: "Epic", labels: ["epic", "in-pass"], trusted: true, dependsOn: [] }, { number: 6700, title: "Child", labels: ["parked"], trusted: true, dependsOn: [], epic: 6652 }];
  const text = prompts().supervisor({ issues, running: [], now: 0, main: "", parked: [], prs: [{ number: 6681, issue: 6652, checks: "success", failing: [], conflicting: false }] });
  assert.match(text, /#6652 \[epic, in-pass\] Epic — aucune passe ne tourne pour lui : son epic attend ses tickets enfants encore ouverts ; sa PR #6681 : CI success, sans conflit\n/);
});

test("the supervisor reads which `in-pass` tickets no pass runs for, with their PR's CI, and is told they are not under review (#5423, 3)", () => {
  const issues: Issue[] = [{ number: 5361, title: "Epic", labels: ["epic", "in-pass"], trusted: true, dependsOn: [] }, { number: 7, title: "Judged", labels: ["in-pass"], trusted: true, dependsOn: [] }];
  const running = [{ kind: "pass", issue: 7, pr: 8, worktree: null, name: "pass-7", dir: "/nowhere", started: 0 }] as unknown as Parameters<ReturnType<typeof prompts>["supervisor"]>[0]["running"];
  const text = prompts().supervisor({ issues, running, now: 0, main: "", parked: [], prs: [{ number: 5394, issue: 5361, checks: "success", failing: [], conflicting: false }] });
  assert.match(text, /#5361 \[epic, in-pass\] Epic — aucune passe ne tourne pour lui ; sa PR #5394 : CI success, sans conflit/);
  assert.match(text, /#7 \[in-pass\] Judged\n/);
  // A ticket whose proof is made or waits its turn is said so, and is neither parked for the chef nor filed as a kitchen defect (#6267).
  const proving = prompts().supervisor({ issues, running: [], now: 0, main: "", parked: [], proofs: [5361, 7], prs: [{ number: 5394, issue: 5361, checks: "success", failing: [], conflicting: false }] });
  assert.match(proving, /#5361 \[epic, in-pass\] Epic — sa preuve se fait ou attend son tour\n#7 \[in-pass\] Judged — sa preuve se fait ou attend son tour\n/);
  assert.doesNotMatch(proving, /Epic — aucune passe|Judged — aucune passe/);
  const queued = prompts().supervisor({ issues, running: [], now: 0, main: "", parked: [], passWaits: [7], prs: [{ number: 5394, issue: 5361, checks: "success", failing: [], conflicting: false }] });
  assert.match(queued, /#7 \[in-pass\] Judged — sa passe attend une place/);
  assert.doesNotMatch(queued, /Judged — aucune passe/);
  const prompt = readFileSync(join(import.meta.dirname, "../../../agents/kitchen/supervisor.md"), "utf8");
  assert.match(prompt, /sa passe attend une place/);
  assert.match(prompt, /N'écris jamais que sa revue est en cours/);
  assert.match(prompt, /plus de trente minutes \(« updated at »/);
  assert.match(prompt, /« sa preuve se fait ou attend son tour » : [^\n]*tu ne le mets jamais sur la carte du chef \(ni `chef` ni `blocked`\) et tu ne le déposes jamais comme défaut de la cuisine \(`kitchen`\)/);
});

test("a supervisor split of a parked epic child opens its tickets on the epic and comments their numbers; any other supervisor split is refused, said", async () => {
  const opened: string[] = [];
  const comments: string[] = [];
  const logs: string[] = [];
  const act = { open: async (title: string) => (opened.push(title), 40 + opened.length), labels: async () => {}, latest: async () => [], comments: async () => [], comment: async (n: number, body: string) => void comments.push(`#${n} ${body}`), close: async () => {}, body: async () => "", blockers: async () => [] } as unknown as Gestures;
  const issues = new Map([
    [7, { number: 7, title: "child", labels: ["parked"], trusted: true, dependsOn: [], epic: 3 }],
    [9, { number: 9, title: "lone", labels: ["parked"], trusted: true, dependsOn: [] }],
  ]);
  const tickets = [{ title: "app", body: "a" }, { title: "station", body: "b" }];
  await applyAgentActions([{ split: 7, tickets }, { split: 9, tickets }], { act, issues: issues as never, log: (line) => logs.push(line), who: "supervisor" });
  assert.deepEqual(opened, ["app", "station"]);
  assert.ok(comments.some((c) => c.startsWith("#7 ") && c.includes("#41, #42")));
  assert.ok(comments.some((c) => c.startsWith("#9 ") && c.includes("split refused")));
  assert.ok(logs.some((l) => l.includes("#9 split refused")));
});

test("a supervisor's park with `after` holds the ticket back by a dependency, not a park; a park for someone outside the kitchen is unchanged (#5847)", async () => {
  const appended: string[] = [];
  const { act, done } = recorder();
  (act as unknown as { appendToBody: (n: number, l: string) => Promise<void> }).appendToBody = async (n, l) => void appended.push(`#${n}: ${l}`);
  const issues = new Map([[5, { number: 5, title: "t", labels: ["fire", "parked"], trusted: true, dependsOn: [] }], [6, { number: 6, title: "t", labels: ["fire"], trusted: true, dependsOn: [] }], [9, { number: 9, title: "t", labels: ["fire"], trusted: true, dependsOn: [] }]]);
  await applyAgentActions([{ park: 5, reason: "for the kitchen: capture scenarios; follow up on 2026-12-17", after: [9] }, { park: 6, reason: "for the client: a reply; follow up on 2026-12-20" }], { act, issues, log: () => {}, who: "supervisor" });
  assert.deepEqual(appended, ["#5: Depends on #9 (noted by the supervisor)."]);
  assert.deepEqual(done.filter((line) => /^labels/.test(line)), ["labels #5 + -parked", "labels #6 +parked -"]);
  assert.ok(!done.some((line) => /#6.*Held back/.test(line)));
  assert.deepEqual(dependsOn("Do it.\n\nDepends on #9 (noted by the supervisor)."), [9]);
  const t = { number: 5, title: "t", labels: ["fire"], trusted: true, dependsOn: [9] };
  assert.equal(free(t, new Set([9])), false);
  assert.equal(free(t, new Set()), true);
});

test("a supervisor split of a split epic opens children of that epic; a refused split drops the supervisor's comment claiming it (#5872)", async () => {
  const opened: string[] = [];
  const comments: string[] = [];
  const act = { open: async (title: string, body: string) => (opened.push(`${title}|${body}`), 50 + opened.length), labels: async () => {}, latest: async () => [], comments: async () => [], comment: async (n: number, body: string) => void comments.push(`#${n} ${body}`), close: async () => { throw new Error("an epic never closes"); }, body: async () => "", blockers: async () => [] } as unknown as Gestures;
  const issues = new Map([
    [3, { number: 3, title: "epic", labels: ["epic", "parked"], trusted: true, dependsOn: [], split: true, children: [4] }],
    [9, { number: 9, title: "lone", labels: ["parked"], trusted: true, dependsOn: [] }],
  ]);
  const tickets = [{ title: "missing", body: "m" }];
  await applyAgentActions([{ split: 3, tickets }, { split: 9, tickets }, { comment: 9, body: "I split it into a child ticket" }], { act, issues: issues as never, log: () => {}, who: "supervisor" });
  assert.equal(opened.length, 1);
  assert.match(opened[0]!, /^missing\|[\s\S]*Epic: #3\n/);
  assert.ok(comments.some((c) => c.startsWith("#3 ") && c.includes("#51")));
  assert.ok(comments.some((c) => c.startsWith("#9 ") && c.includes("split refused")));
  assert.ok(!comments.some((c) => c.includes("I split it")));
});

test("a supervisor split of a split epic names only the new children, not the ones the epic already had (#5872)", async () => {
  const opened: string[] = [];
  const comments: string[] = [];
  const old = [{ number: 4, title: "old", body: "x\n\nEpic: #3\nSplit from #3.", trusted: true }, { number: 5, title: "older", body: "x\n\nEpic: #3\nSplit from #3.", trusted: true }];
  const act = { open: async (title: string) => (opened.push(title), 60 + opened.length), labels: async () => {}, latest: async () => old, comments: async () => [], comment: async (n: number, body: string) => void comments.push(`#${n} ${body}`) } as unknown as Gestures;
  const issues = new Map([[3, { number: 3, title: "epic", labels: ["epic", "parked"], trusted: true, dependsOn: [], split: true, children: [4, 5] }]]);
  await applyAgentActions([{ split: 3, tickets: [{ title: "missing", body: "m" }] }], { act, issues: issues as never, log: () => {}, who: "supervisor" });
  assert.deepEqual(opened, ["missing"]);
  assert.ok(comments.some((c) => c.includes("added #61 as") && !c.includes("#4") && !c.includes("#5,")));
});

test("the supervisor reads why the kitchen does not take a ready ticket (#5919)", () => {
  const issues: Issue[] = [{ number: 5859, title: "Ready", labels: ["fire"], trusted: true, dependsOn: [] }];
  const text = prompts().supervisor({ issues, running: [], now: 0, main: "", parked: [], notTaken: new Map([[5859, "no rule takes it"]]) });
  assert.match(text, /#5859 \[fire\] Ready — prêt, la cuisine ne le prend pas : no rule takes it/);
});

test("a running agent's last activity is now minus its last write, never negative nor above its age (#6076)", () => {
  const dir = mkdtempSync(join(tmpdir(), "last-activity-"));
  const now = Date.parse("2026-12-19T15:45:00Z");
  const run = { dir, started: now - 404 * 60_000 } as Run;
  assert.equal(lastActivity(run, now), 404, "no stream yet: since the start");
  const wroteAt = (time: number) => utimesSync(join(dir, "stream.jsonl"), time / 1000, time / 1000);
  writeFileSync(join(dir, "stream.jsonl"), "");
  wroteAt(now - 7 * 60_000);
  assert.equal(lastActivity(run, now), 7);
  wroteAt(now + 11 * 60_000);
  assert.equal(lastActivity(run, now), 0, "a write dated in the future is not a negative age");
  wroteAt(now - 900 * 60_000);
  assert.equal(lastActivity(run, now), 404, "a write before the start does not exceed the run's age");
  rmSync(dir, { recursive: true });
});

test("the facts read 'dernière activité il y a N min' with N >= 0, whatever the clock of the write (#6082)", () => {
  const dir = mkdtempSync(join(tmpdir(), "last-activity-"));
  const now = Date.parse("2026-12-20T03:14:00Z");
  const run = { name: "cook-1", kind: "cook", issue: 1, dir, started: now - 203 * 60_000 } as Run;
  writeFileSync(join(dir, "stream.jsonl"), "");
  const facts = () => prompts().supervisor({ issues: [], running: [run], now, main: "", parked: [] });
  // A write read as local time on a clock ahead of UTC lands in the future: 0, never -16.
  for (const [wrote, expected] of [[now - 5 * 60_000, 5], [now + 16 * 60_000, 0], [now + 2 * 3_600_000, 0]] as const) {
    utimesSync(join(dir, "stream.jsonl"), wrote / 1000, wrote / 1000);
    assert.match(facts(), new RegExp(`depuis 203 min, dernière activité il y a ${expected} min`));
  }
  assert.equal(lastActivity({ dir, started: Number.NaN } as Run, now), 0, "an unreadable start is not NaN");
  rmSync(dir, { recursive: true });
});

test("the contract of a proof tool is one file, told as it is to every cook (in any project) and to the pass (#6110)", () => {
  const contract = read("proof-tool");
  for (const mode of ["auto", "chef"] as const) {
    const text = prompts({ dir: PROMPTS, design: () => mode });
    assert.ok(text.cook(inputs.cook).includes(contract), `${mode}: the cook reads it`);
    assert.ok(text.pass(inputs.pass).includes(contract), `${mode}: the pass reads it`);
  }
  for (const word of ["--gallery .brigade-proof", "BRIGADE_WORKTREE", "no-display.txt", "<screen>.png", "no `review.json`", ".brigade/tools.json", "\"command\""]) assert.ok(contract.includes(word), word);
  assert.match(readFileSync(join(PROMPTS, "../../docs/tools.md"), "utf8"), /agents\/kitchen\/proof-tool\.md/);
});

test("the manager's prompt carries the proof-of-concept state read on the base branch's product doc, and none when there is no subsection (#6627)", async () => {
  const { proofOfConceptRead } = await import("../../src/epics/proof-of-concept.ts");
  const doc = (box: string) => `## Direction\n\n### Proof of concept\n\nEnd to end: a player lands a hit\n\n- [${box}] runs end to end\n`;
  const git = (files: Record<string, string>) => async (_clone: string, args: string[]) => {
    const found = files[args[1]!.replace("origin/main:", "")];
    if (found === undefined) throw new Error("missing");
    return found;
  };
  const claude = "- **Product doc**: `docs/product.md`";
  const text = prompts();
  const prompt = async (files: Record<string, string>) => text.manager({ tickets: ["#1 t", ...(await proofOfConceptRead(git(files), "clone", "main"))] });
  const unchecked = await prompt({ "CLAUDE.md": claude, "docs/product.md": doc(" ") });
  assert.match(unchecked, /Le proof of concept du projet\n\nPas coché : a player lands a hit/);
  assert.match(await prompt({ "CLAUDE.md": claude, "docs/product.md": doc("x") }), /Le proof of concept du projet\n\nCoché/);
  const today = text.manager({ tickets: ["#1 t"] });
  assert.equal(await prompt({ "CLAUDE.md": claude, "docs/product.md": "## Direction\n\n### Next milestones\n1. A\n" }), today);
  assert.equal(await prompt({ "CLAUDE.md": "no binding" }), today);
  assert.equal(await prompt({}), today);
  const rules = readFileSync(new URL("../../../agents/kitchen/manager.md", import.meta.url), "utf8");
  assert.match(rules, /ne crée que des tickets qui rapprochent/);
  assert.match(rules, /attend le proof of concept/);
});
