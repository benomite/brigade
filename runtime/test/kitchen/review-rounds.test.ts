import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/shared/index.ts";
import { TRIES_MAX } from "../../src/kitchen/decide.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { AGENT, fakeGh, origin, turnsUntil, type FakeIssue } from "../support/fake-kitchen.ts";
import { ENV_GIT } from "../outils.ts";

const REMARK = "the error message should name the file it could not read";

function refusingKitchen(trifecta: string) {
  const { root, clone } = origin();
  const agent = join(root, "refusing-agent.sh"), passes = join(root, "passes").replaceAll("\\", "/");
  writeFileSync(agent, AGENT.replace(`*"Tu es le **pass**"*) `, `*"Tu es le **pass**"*) echo pass >> "${passes}"; `).replace("fine\\nVERDICT: merge", `fine\\n${trifecta}\\nVERDICT: refuse — ${REMARK}`), { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const lines: string[] = [];
  const open = () =>
    openKitchen({
      repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(ENV_GIT, clone),
      launch: (_kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env: ENV_GIT, secrets: {} }),
      places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
    });
  const ticket = fake.issues.get(issue) as FakeIssue;
  const passCount = () => (existsSync(passes) ? readFileSync(passes, "utf8").split("\n").filter(Boolean).length : 0);
  return { fake, ticket, lines, open, passCount };
}

test("a delivery the pass refuses at every round is merged at its last round on green gates and CI, even with the kitchen restarted between rounds, and the pass's remarks stay on its ticket", async () => {
  const { fake, ticket, lines, open, passCount } = refusingKitchen("TRIFECTA: none");
  const before = open();
  await turnsUntil(() => ticket.labels.includes(`try:${TRIES_MAX - 1}`) && !ticket.labels.includes("taken"), before.turn, 5);
  const restarted = open();
  await turnsUntil(() => ticket.closed === true || ticket.labels.includes("parked"), restarted.turn, 5);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
  assert.equal(passCount(), TRIES_MAX);
  assert.ok(!ticket.labels.includes("parked"), ticket.labels.join(","));
  const remarks = ticket.comments.find((body) => body.startsWith("The pass refused this delivery at its last try")) ?? "";
  assert.equal(remarks, `The pass refused this delivery at its last try (${TRIES_MAX}/${TRIES_MAX}): it goes back to no cook and goes on to its merge, its gates and CI green. The pass's remaining remarks, kept here for a later ticket:\n\n${REMARK}`);
});

for (const [trifecta, when] of [["TRIFECTA: a way out — it sends the report to example.com", "names a leg of the lethal trifecta"], ["", "does not say it reopens no leg"]] as const) {
  test(`a delivery whose pass refuses its last round and ${when} is not merged: it is parked for the supervisor as before`, async () => {
    const { fake, ticket, lines, open, passCount } = refusingKitchen(trifecta);
    const kitchen = open();
    await turnsUntil(() => ticket.labels.includes("parked"), kitchen.turn, 5);
    assert.equal(fake.prs[0]?.merged, false, lines.join("\n"));
    assert.equal(passCount(), TRIES_MAX);
    assert.match(ticket.comments.at(-1) ?? "", new RegExp(`^Parked for the supervisor: refused ${TRIES_MAX} times\\. Last reason: refused by the pass: ${REMARK}`));
  });
}
