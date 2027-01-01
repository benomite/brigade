// A ticket's sheet details (#5279): the history, what it asks, what was done — read when the sheet opens, kept until the ticket changes.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { holdTheDetailsGitHub, plain, type CardKey } from "../src/details-github.ts";
import type { AnswerGitHub } from "../src/account/board/client.ts";

const label = (event: string, name: string, at: string | undefined) => ({ event, label: { name }, ...(at === undefined ? {} : { created_at: at }) });
const issue = { created_at: "2026-01-01T08:00:00Z", closed_at: "2026-01-09T08:00:00Z", body: "Intro\n\n## Acceptance criteria\n- a thing works\n- <b>another</b>\n\n## Notes\nlater" };
const timeline = [
  label("labeled", "taken", "2026-01-02T08:00:00Z"),
  label("labeled", "try:2", "2026-01-04T08:00:00Z"),
  label("labeled", "parked:chef", "2026-01-05T08:00:00Z"),
  label("unlabeled", "parked:chef", "2026-01-06T08:00:00Z"),
  label("labeled", "in-pass", undefined),
];
const comments = [{ created_at: "2026-01-03T08:00:00Z", body: "old" }, { created_at: "2026-01-04T07:59:30Z", body: "Refused: **tests missing**" }, { created_at: "2026-01-05T09:00:00Z", body: "later" }];
const pull = { created_at: "2026-01-03T09:00:00Z", merged_at: "2026-01-07T08:00:00Z", base: { ref: "epic/9" }, body: "Closes #7\n\nDid it ![shot](https://x.test/a.png) <script>x</script>\nCloses #7" };

function fake(over: Record<string, unknown> = {}) {
  const paths: string[] = [];
  const data: Record<string, unknown> = { "/issues/7": issue, "/issues/7/comments": comments, "/issues/7/timeline": timeline, "/pulls/8": pull, ...over };
  const call = async (path: string): Promise<AnswerGitHub> => {
    paths.push(path);
    const found = Object.entries(data).find(([key]) => path.startsWith(`/repos/o/r${key}`) && !(key === "/issues/7" && path.length > "/repos/o/r/issues/7".length + 0 && path.includes("/", "/repos/o/r/issues/7".length)));
    return found === undefined ? { status: 404, data: {} } : { status: 200, data: found[1] };
  };
  return { paths, call };
}
const key = (k: string): CardKey => ({ key: k });

describe("the engine that cooked a ticket (#5861)", () => {
  test("it is the last `engine:` label of the timeline; a ticket with none has no engine", async () => {
    const read = (life: unknown[]) => holdTheDetailsGitHub({ appeler: fake({ "/issues/7/timeline": life }).call, enPause: () => null }).lire("o/r", 7, null, key("a"));
    const two = await read([label("labeled", "engine:claude-subscription", "2026-01-02T08:00:00Z"), label("labeled", "engine:codex", "2026-01-03T08:00:00Z")]);
    assert.equal("engine" in two ? two.engine : "none", "codex");
    const none = await read(timeline);
    assert.ok(!("sans" in none) && none.engine === undefined && "history" in none);
  });

  test("a label that names the model, `engine:<id>:<model>`, gives the engine and its model, a colon of the model included (#6734)", async () => {
    const read = (life: unknown[]) => holdTheDetailsGitHub({ appeler: fake({ "/issues/7/timeline": life }).call, enPause: () => null }).lire("o/r", 7, null, key("a"));
    const cooked = await read([label("labeled", "engine:codex", "2026-01-02T08:00:00Z"), label("labeled", "engine:endpoint:qwen2.5-coder:32b", "2026-01-03T08:00:00Z")]);
    assert.deepEqual("engine" in cooked ? [cooked.engine, cooked.model] : [], ["endpoint", "qwen2.5-coder:32b"]);
    const before = await read([label("labeled", "engine:endpoint:open-model", "2026-01-02T08:00:00Z"), label("labeled", "engine:codex", "2026-01-03T08:00:00Z")]);
    assert.deepEqual("engine" in before ? [before.engine, before.model] : [], ["codex", undefined]);
  });
});

describe("the details of a sheet (#5279)", () => {
  test("each history event has its date, an event without a date is absent, in order", async () => {
    const { call } = fake();
    const got = await holdTheDetailsGitHub({ appeler: call, enPause: () => null }).lire("o/r", 7, 8, key("a"));
    assert.ok(!("sans" in got));
    assert.deepEqual((got as { history: unknown }).history, [
      { event: "filed", at: "2026-01-01T08:00:00.000Z" },
      { event: "taken", at: "2026-01-02T08:00:00.000Z" },
      { event: "delivered", at: "2026-01-03T09:00:00.000Z" },
      { event: "sent back", at: "2026-01-04T08:00:00.000Z", try: 2 },
      { event: "parked", at: "2026-01-05T08:00:00.000Z" },
      { event: "answered", at: "2026-01-06T08:00:00.000Z" },
      { event: "merged", at: "2026-01-07T08:00:00.000Z" },
      { event: "released", at: "2026-01-09T08:00:00.000Z" },
    ]);
  });

  test("each step of a ticket's life, from its labels, with what its runs spent from it to the next step (#4045)", async () => {
    const life = [
      label("labeled", "fire", "2026-01-01T09:00:00Z"),
      label("labeled", "taken", "2026-01-01T10:00:00Z"),
      label("labeled", "in-pass", "2026-01-01T12:00:00Z"),
      label("labeled", "spent:300k", "2026-01-01T12:00:05Z"),
      label("labeled", "try:1", "2026-01-01T13:00:00Z"),
      label("unlabeled", "spent:300k", "2026-01-01T13:00:05Z"),
      label("labeled", "spent:340k", "2026-01-01T13:00:05Z"),
      label("labeled", "fire", "2026-01-01T13:00:10Z"),
      label("labeled", "taken", "2026-01-01T14:00:00Z"),
      label("labeled", "in-pass", "2026-01-01T15:00:00Z"),
      label("labeled", "spent:1.2m", "2026-01-01T15:00:04Z"),
      label("labeled", "approved", "2026-01-01T16:00:00Z"),
      label("labeled", "spent:1.3m", "2026-01-01T16:00:03Z"),
    ];
    const got = await holdTheDetailsGitHub({ appeler: fake({ "/issues/7/timeline": life, "/pulls/8": { ...pull, base: { ref: "main" } } }).call, enPause: () => null }).lire("o/r", 7, 8, key("a"));
    assert.deepEqual((got as { history: unknown }).history, [
      { event: "filed", at: "2026-01-01T08:00:00.000Z" },
      { event: "qualified", at: "2026-01-01T09:00:00.000Z" },
      { event: "taken", at: "2026-01-01T10:00:00.000Z", tokens: 300_000 },
      { event: "delivered", at: "2026-01-01T12:00:00.000Z", tokens: 40_000 },
      { event: "sent back", at: "2026-01-01T13:00:00.000Z", try: 1 },
      { event: "taken", at: "2026-01-01T14:00:00.000Z", try: 2, tokens: 860_000 },
      { event: "delivered", at: "2026-01-01T15:00:00.000Z", tokens: 100_000 },
      { event: "approved", at: "2026-01-01T16:00:00.000Z" },
      { event: "merged", at: "2026-01-07T08:00:00.000Z" },
    ]);
  });

  test("acceptance criteria, else the body start; the PR text loses its closing lines; HTML and images are text", async () => {
    const got = (await holdTheDetailsGitHub({ appeler: fake({ "/issues/7": { ...issue, body: "x".repeat(900) } }).call, enPause: () => null }).lire("o/r", 7, null, key("n"))) as { asks: string; history: unknown[] };
    assert.equal(got.asks.length, 400);
    assert.deepEqual(got.history.length, 5);
    const full = (await holdTheDetailsGitHub({ appeler: fake().call, enPause: () => null }).lire("o/r", 7, 8, key("a"))) as { asks: string; done: string; refusal?: string };
    assert.equal(full.asks, "- a thing works\n- another");
    assert.equal(full.done, "Did it shot x");
    assert.equal(plain("a <!-- hidden --> ![alt](https://evil/p.png) <img src=x>b"), "a  alt b");
  });

  test("the latest refusal shows while it applies, and goes once merged", async () => {
    const open = fake({ "/pulls/8": { ...pull, merged_at: null } });
    const got = (await holdTheDetailsGitHub({ appeler: open.call, enPause: () => null }).lire("o/r", 7, 8, key("a"))) as { refusal?: string };
    assert.equal(got.refusal, "Refused: **tests missing**");
    const merged = (await holdTheDetailsGitHub({ appeler: fake().call, enPause: () => null }).lire("o/r", 7, 8, key("a"))) as { refusal?: string };
    assert.equal(merged.refusal, undefined);
  });

  test("an unchanged ticket reads once; a changed one reads again", async () => {
    const { call, paths } = fake();
    const held = holdTheDetailsGitHub({ appeler: call, enPause: () => null });
    await held.lire("o/r", 7, 8, key("a"));
    const calls = paths.length;
    await held.lire("o/r", 7, 8, key("a"));
    assert.equal(paths.length, calls);
    await held.lire("o/r", 7, 8, key("b"));
    assert.equal(paths.length, 2 * calls);
  });

  test("nothing starts during a quota pause; a failure is said as failed, and the retry reads again", async () => {
    const { call, paths } = fake();
    let pause: string | null = "paused until 17:00";
    const held = holdTheDetailsGitHub({ appeler: call, enPause: () => pause });
    assert.deepEqual(await held.lire("o/r", 7, 8, key("a")), { sans: "not read: paused until 17:00" });
    assert.equal(paths.length, 0);
    pause = null;
    let failing = true;
    const flaky = holdTheDetailsGitHub({ appeler: async (path) => (failing ? { status: 500, data: {} } : call(path)), enPause: () => null });
    const first = await flaky.lire("o/r", 7, 8, key("a"));
    assert.ok("sans" in first && first.sans.startsWith("not read:"));
    failing = false;
    assert.ok(!("sans" in (await flaky.lire("o/r", 7, 8, key("a")))));
  });
});
