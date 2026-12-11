// L'écran de la démo (#5595) : l'offre, le ticket suivi à chaque étape, `Merge` une fois la PR prête, puis `Add your own project`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ADD_OWN, CREATE, MERGE, OFFER, SERVED, SIGN_IN, STEPS, holdTheDemo } from "../../../src/vue/demo/demo.js";
import { Fake } from "../../helpers/false-vue.ts";

const doc = { createElement: (balise: string) => new Fake(balise) };
function rig(follow: Array<unknown>, create: unknown | unknown[] = { state: "ready", repository: "newbie/brigade-demo", issue: { url: "https://github.com/newbie/brigade-demo/issues/1" } }) {
  const calls: string[] = [];
  let shown: Fake | undefined;
  let poll = () => {};
  const bridge = {
    creerLaDemo: async () => (calls.push("create"), Array.isArray(create) ? create.shift() : create),
    seConnecterAGitHub: async () => (calls.push("sign-in"), { connecte: true }),
    suivreLaDemo: async (repository: string, issue: number) => (calls.push(`follow ${repository}#${issue}`), follow.shift()),
    fusionnerLaDemo: async (repository: string, pr: number) => (calls.push(`merge ${repository} ${pr}`), { state: "merged" }),
  };
  const demo = holdTheDemo({ pont: bridge as never, render: () => void (shown = demo.see(doc, true) as unknown as Fake), openAddition: () => void calls.push("addition"), every: (tick) => void (poll = tick), stop: () => void calls.push("stop") });
  const view = () => (shown = demo.see(doc, true) as unknown as Fake);
  const click = (label: string) => (view().dessous("button").find(({ textContent }) => textContent === label) ?? assert.fail(`no button ${label}`)).click();
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const marks = () => view().dessous("li").map(({ textContent, dataset }) => `${dataset.etat}:${textContent}`);
  return { calls, view, click, settle, marks, tick: () => (poll(), settle()) };
}

test("with no project the offer is one primary button, and one click creates the demo and follows its ticket", async () => {
  const r = rig([{ state: "followed", step: "queued" }]);
  assert.match(r.view().textContent, new RegExp(OFFER));
  assert.equal(r.view().dessous("button").some(({ textContent }) => textContent === CREATE), true);
  r.click(CREATE);
  await r.settle();
  assert.deepEqual(r.calls, ["create", "follow newbie/brigade-demo#1"]);
  assert.deepEqual(r.marks(), ["en-cours:Queued", "a-venir:Taken by a cook on this computer", "a-venir:Pull request open", "a-venir:Ready to merge", "a-venir:Served"]);
});

test("each step shows as the rail moves; Merge appears only once the pull request is ready, and merges it", async () => {
  const r = rig([{ state: "followed", step: "queued" }, { state: "followed", step: "cooking" }, { state: "followed", step: "pr-open", pr: 2 }, { state: "followed", step: "ready", pr: 2 }]);
  r.click(CREATE);
  await r.settle();
  for (const [at, [step]] of STEPS.slice(1, 4).entries()) {
    await r.tick();
    assert.match(r.marks()[at + 1] ?? "", /^en-cours:/, step);
    assert.equal(r.view().dessous("button").some(({ textContent }) => textContent === MERGE), step === "ready");
  }
  r.click(MERGE);
  await r.settle();
  assert.deepEqual(r.calls.slice(-2), ["merge newbie/brigade-demo 2", "stop"]);
  assert.match(r.view().textContent, new RegExp(SERVED));
});

test("after the merge, Add your own project opens the add-project screen", async () => {
  const r = rig([{ state: "followed", step: "merged" }]);
  r.click(CREATE);
  await r.settle();
  assert.match(r.view().textContent, new RegExp(SERVED));
  r.click(ADD_OWN);
  assert.equal(r.calls.at(-1), "addition");
});

test("a failed creation shows its sentence and offers the demo again", async () => {
  const r = rig([], { state: "failed", reason: "GitHub cannot be reached: check your internet connection, then try the demo again." });
  r.click(CREATE);
  await r.settle();
  assert.match(r.view().textContent, /check your internet connection/);
  assert.equal(r.view().dessous("button").some(({ textContent }) => textContent === CREATE), true);
});

test("a demo refused for the sign-in offers Sign in to GitHub in the app, and signing in tries the demo again", async () => {
  const ready = { state: "ready", repository: "newbie/brigade-demo", issue: { url: "https://github.com/newbie/brigade-demo/issues/1" } };
  const r = rig([], [{ state: "failed", signIn: true, reason: "Your GitHub sign-in lacks the permission to put the demo's checks on your account: choose Sign in to GitHub in the app again and accept, then try the demo again." }, ready]);
  r.click(CREATE);
  await r.settle();
  r.click(SIGN_IN);
  await r.settle();
  assert.deepEqual(r.calls.slice(0, 3), ["create", "sign-in", "create"]);
  assert.equal(r.view().dessous("li").length > 0, true);
});

test("a failure that signing in cannot mend offers no Sign in button", async () => {
  const r = rig([], { state: "failed", reason: "GitHub cannot be reached." });
  r.click(CREATE);
  await r.settle();
  assert.equal(r.view().dessous("button").some(({ textContent }) => textContent === SIGN_IN), false);
});
