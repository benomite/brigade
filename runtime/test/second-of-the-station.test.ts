import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { claude } from "../src/engine/claude/claude.ts";
import { codex } from "../src/engine/codex/codex.ts";
import { configure } from "../src/sandbox/configuration.ts";
import { setUpSandbox } from "../src/sandbox/local.ts";
import { hooksOfBlockage } from "../src/shared/second/hook-of-blockage.ts";
import { hooksOfParking } from "../src/shared/second/hook-of-parking.ts";
import { hooksOfTheFile } from "../src/shared/second/hook-of-the-file.ts";
import { ROLE_OF_SECOND, settingsOfSecond } from "../src/shared/second/launch.ts";
import { playParking } from "../src/shared/second/parking-command.ts";
import { brandOfWait } from "../src/shared/second/parking-words.ts";
import { park, unpark } from "../src/shared/second/parking-writes.ts";
import { blockAwaiting } from "../src/shared/second/block-awaiting.ts";
import { applyActions, ticketingOf } from "../src/second/station-actions.ts";
import { queueOf } from "../src/second/station-file.ts";
import { viewOfIssues } from "../src/second/station-view.ts";
import { gistTransport } from "../src/shared/code-host/github/gist-transport.ts";

const ROOT = join(import.meta.dirname, "../..");
const GITHUB_TICKETS = ["github", "o/r"] as const;

test("the second's role and hooks have one source, in the runtime: the app keeps no copy of them", () => {
  assert.equal(ROLE_OF_SECOND, join(ROOT, "runtime/src/shared/second/role.md"));
  assert.ok(existsSync(ROLE_OF_SECOND));
  const left = readdirSync(join(ROOT, "app/src/second")).filter((name) => name === "role.md" || ["launch.ts", "hook-of-the-file.ts", "hook-of-blockage.ts", "hook-of-parking.ts", "blockage-of-second.ts", "context-of-blockage.ts"].includes(name));
  assert.deepEqual(left, [], "these live in runtime/src/shared/second/: import them from there, never copy them back");
});

const REQUEST = { role: "second", calibration: { model: "opus", effort: "medium" }, input: "hello", cwd: "/w", write: false, environment: {}, relay: {}, sandbox: (command: string, args: string[]) => ({ commande: command, args }) } as const;

test("the engine renders the second's role and hooks, and nothing else of a cook's launch changes", () => {
  const settings = settingsOfSecond(hooksOfTheFile({ node: "/n", gh: "gh", cible: { nom: "p", depot: "o/r" }, script: "/s/file.ts" }), hooksOfBlockage({ node: "/n", cible: { nom: "p" }, views: "/v" }), hooksOfParking({ node: "/n", cible: { nom: "p", depot: "o/r" }, script: "/s/parking.ts" }));
  const launch = claude.start("claude", { ...REQUEST, second: { role: ROLE_OF_SECOND, settings } });
  const args = launch.args;
  assert.equal(args[args.indexOf("--append-system-prompt-file") + 1], ROLE_OF_SECOND);
  assert.deepEqual(JSON.parse(args[args.indexOf("--settings") + 1] as string), settings);
  assert.deepEqual(Object.keys(settings.hooks ?? {}).sort(), ["SessionStart", "UserPromptSubmit"]);
  assert.match(JSON.stringify(settings), /blockage-of-second\.ts.*\/v/);
  assert.ok(args.indexOf("--disallowedTools") > args.indexOf("--settings"));
  assert.ok(!claude.start("claude", REQUEST).args.includes("--settings"));
  assert.match(codex.start("codex", { ...REQUEST, second: { role: ROLE_OF_SECOND, settings }, privateTemp: mkdtempSync(join(tmpdir(), "second-codex-")) }).input, /^You are \*\*the second\*\*[\s\S]*\n\nhello$/);
});

test("a second whose launch carries hooks keeps them next to the sandbox's own on a Mac", () => {
  const config = configure({ worktree: "/Users/chef/wt", caches: [], hotes: [], home: "/Users/chef" });
  const second = { role: "/r.md", settings: { hooks: { SessionStart: [{ hooks: [{ type: "command", command: "echo queue" }] }] } } };
  const args = setUpSandbox(claude.start("claude", { ...REQUEST, second }).args, config);
  assert.equal(args.filter((one) => one === "--settings").length, 1, "claude takes one --settings");
  const hooks = (JSON.parse(args[args.indexOf("--settings") + 1] as string) as { hooks: Record<string, unknown[]> }).hooks;
  assert.ok(hooks.PreToolUse && hooks.SessionStart);
});

test("the station parks and unparks with the comment and the labels the app writes", async () => {
  const calls: string[] = [];
  const store = {
    comment: async (ticket: number, body: string, marker = "") => { calls.push(`comment ${ticket} ${JSON.stringify([body, marker])}`); return ""; },
    labels: async (ticket: number, add: string[], remove: string[] = []) => {
      calls.push(`labels ${ticket} +${add} -${remove}`);
      if (remove.some((one) => one === "waiting" || one === "blocked-on-human")) throw new Error("gh: Could not resolve to a Label with the name 'waiting'");
    },
  };
  const input = { quoi: "the client's answer", qui: "the client", relance: "2027-01-15" };
  const written = await park(ticketingOf(store, ...GITHUB_TICKETS), 12, input);
  assert.ok("fait" in written);
  assert.equal(calls[0], `comment 12 ${JSON.stringify(["", brandOfWait(input, new Date(2027, 0, 15))])}`);
  assert.match(brandOfWait(input, new Date(2027, 0, 15)), /^<!-- brigade:parked /);
  assert.equal(calls[1], "labels 12 +parked -");
  calls.length = 0;
  const back = await unpark(ticketingOf(store, ...GITHUB_TICKETS), 12);
  assert.ok("fait" in back && /no longer carries `parked`/.test(back.fait), JSON.stringify(back));
  assert.deepEqual(calls, ["labels 12 + -parked", "labels 12 + -parked:chef", "labels 12 + -waiting", "labels 12 + -blocked-on-human"]);
  const refused = await park(ticketingOf({ ...store, comment: async () => { throw new Error("HTTP 403"); } }, ...GITHUB_TICKETS), 12, input);
  assert.ok("refus" in refused && /nothing was changed/.test(refused.refus));
  const stuck = await unpark(ticketingOf({ ...store, labels: async () => { throw new Error("HTTP 403"); } }, ...GITHUB_TICKETS), 12);
  assert.ok("refus" in stuck && /nothing was changed: GitHub did not remove `parked`/.test(stuck.refus));
});

test("the parking command is the computer's: same usage, same checks, same exit codes", async () => {
  const said: string[] = [];
  const world = { park: async () => ({ fait: "parked", detail: "here" }), unpark: async () => ({ fait: "unparked", detail: "there" }), today: new Date(2026, 11, 26), tell: (l: string) => said.push(`out ${l}`), retell: (l: string) => said.push(`err ${l}`) };
  assert.equal(await playParking(["park", "o/r#3", "--who", "the client", "--what", "an answer", "--until", "2027-01-02"], world), 0);
  assert.equal(await playParking(["park", "o/r#3", "--who", "the client", "--what", "an answer", "--until", "2026-12-01"], world), 1);
  assert.equal(await playParking(["park", "o/r#3"], world), 2);
  assert.equal(await playParking(["unpark", "o/r#3"], world), 0);
  assert.deepEqual(said.filter((one) => one.startsWith("out")), ["out parked — here", "out unparked — there"]);
  assert.match(said.find((one) => one.startsWith("err nothing is written"))!, /not after today/);
});

test("the station reads the queue before the turn: what awaits the chef, between the same edges as the computer's", async () => {
  assert.equal(blockAwaiting({ file: [], bilans: [], lu: "2026-12-26T10:00:00Z" }).join("\n").trimEnd(), "awaiting   nothing awaits the chef\nend awaiting");
  const labelled = async (label: string) => (label === "parked:chef" ? [{ number: 9, title: "Pick\na name", open: true }] : [{ number: 4, title: "Sign the form", open: true }]);
  const context = await queueOf({ labelled });
  assert.match(context, /awaiting   2 decisions await the chef\n  #4  a human task[^\n]*Sign the form\n  #9  parked for the chef[^\n]*Pick a name\nend awaiting/);
  assert.doesNotMatch(context, /gh issue/);
  const failed = await queueOf({ labelled: async () => { throw new Error("gh: no network"); } });
  assert.match(failed, /file non lue : the project's tickets did not say what awaits the chef\ngh: no network/);
});

test("the view the blockage hook reads lists the rail's cards with what each waits on", () => {
  const view = viewOfIssues([
    { number: 8, title: "b", labels: ["parked:chef"] },
    { number: 3, title: "a", labels: ["fire"] },
    { number: 5, title: "no state", labels: ["bug"] },
  ]);
  assert.deepEqual(view.rail.map((card) => [card.number, card.displayed, card.waitsOn]), [[3, "on the rail", "a free place for a cook"], [8, "waiting for the chef", "the chef"]]);
});

test("the station's gist transport gives every file whole (a cut file is read from its address), and says when GitHub truncated the gist", async () => {
  const answers: Record<string, { status: number; head: string; body: string }> = {
    "/gists/7": { status: 200, head: "HTTP/2.0 200 OK\netag: W/\"abc\"", body: JSON.stringify({ truncated: true, files: { "a.json": { content: "{}" }, "file-x-0.b64": { truncated: true, raw_url: "https://gist.example/raw/file-x-0.b64", content: "AAAA" } } }) },
  };
  const calls: string[][] = [];
  const transport = gistTransport(async (args) => { calls.push(args); return answers[args.at(-1)!] ?? { status: 304, head: "HTTP/2.0 304 Not Modified", body: "" }; }, async (url) => `whole:${url}`);
  const reading = await transport.read("7", null);
  assert.ok(reading !== null && !reading.notModified);
  assert.deepEqual(reading.files, { "a.json": "{}", "file-x-0.b64": "whole:https://gist.example/raw/file-x-0.b64" });
  assert.equal(reading.etag, 'W/"abc"');
  assert.equal(reading.truncated, true);
  assert.deepEqual(await transport.read("8", 'W/"abc"'), { notModified: true });
  assert.deepEqual(calls[1]!.slice(0, 2), ["-H", 'If-None-Match: W/"abc"']);
});

test("the second's gestures in its answer are applied by the station on the project's store: tickets filed, labelled, parked, unparked; a GitLab project is parked on GitLab", async () => {
  const calls: string[] = [];
  const store = {
    open: async (title: string, body: string, labels: string[] = []) => { calls.push(`open ${title}|${body}|${labels}`); return 31; },
    comment: async (ticket: number) => { calls.push(`comment ${ticket}`); return ""; },
    labels: async (ticket: number, add: string[], remove: string[] = []) => { calls.push(`labels ${ticket} +${add} -${remove}`); },
  };
  const tickets = ticketingOf(store, "gitlab", "group/sub/tickets");
  const actions = [{ open: { title: "A bug", body: "It breaks", labels: ["product"] } }, { labels: 31, add: ["idea"], remove: ["triage"] }, { park: 5, who: "the client", what: "an answer", until: "2027-01-02" }, { unpark: 6 }, { labels: 7, add: ["parked"] }, { open: { title: "", body: "x" } }, { park: 5, who: "the client", what: "an answer", until: "2026-01-02" }];
  const answer = await applyActions(`Done, chef.\n\n\`\`\`json\n${JSON.stringify({ actions })}\n\`\`\``, store, tickets, new Date(2026, 11, 26));
  assert.match(answer, /^Done, chef\.\n\n- filed #31\n- #31 labelled\n- in WAITING on GitLab: #5 awaits the client/);
  assert.match(answer, /back to the kitchen on GitLab: #6/);
  assert.match(answer, /park a ticket with a `park` action/);
  assert.match(answer, /a ticket to file needs a title and a body/);
  assert.match(answer, /not after today/);
  assert.doesNotMatch(answer, /```/);
  assert.equal(calls[0], "open A bug|It breaks|product");
  assert.equal(calls[1], "labels 31 +idea -triage");
  assert.equal(await applyActions("no gesture here", store, tickets), "no gesture here");
  const refused = await applyActions(`ok\n\`\`\`json\n{"actions":[{"open":{"title":"t","body":"b"}}]}\n\`\`\``, { ...store, open: async () => { throw new Error("HTTP 403"); } }, tickets);
  assert.match(refused, /- nothing was written: HTTP 403/);
});
