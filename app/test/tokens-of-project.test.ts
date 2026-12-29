import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import type { Locale } from "../src/box.ts";
import { readTheTokensByTicket, readTheTokensOfProject, tokensOfCommandOutput, type RunOfCommand } from "../src/tokens-of-project.ts";
import { PRINCIPAL } from "../src/workstation/role.ts";

const locale: Locale = { node: "/usr/bin/node", runtime: "/app/runtime", racine: "/station", env: { PATH: "/bin" } };
const period = { since: "2026-12-29T00:00:00.000Z", roles: { cook: 5, pass: 3, manager: 2, supervisor: 1, closer: 4 }, noTicket: { cook: 0, pass: 0, manager: 2, supervisor: 1, closer: 0 }, total: 15, work: { merged: 2, sentBack: 1, reworked: 0 } };
const output = JSON.stringify({ timeZone: "Europe/Paris", day: period, week: { ...period, total: 30 } });
const answering = (code: number | null, text: string, errors = ""): { run: RunOfCommand; calls: Array<{ args: string[]; env: Record<string, string | undefined> }> } => {
  const calls: Array<{ args: string[]; env: Record<string, string | undefined> }> = [];
  return { calls, run: async (_node, args, env) => (calls.push({ args, env }), { code, output: text, errors }) };
};

test("the app runs the runtime's tokens command on the project, in the station's folder", async () => {
  const { run, calls } = answering(0, output);
  const read = await readTheTokensOfProject({ locale, project: "parade", run });
  assert.deepEqual(calls.map(({ args }) => args), [[join("/app/runtime", PRINCIPAL), "tokens", "parade"]]);
  assert.equal(calls[0]?.env.BRIGADE_STATION_DIR, "/station");
  assert.ok("day" in read && read.day.total === 15 && read.week.total === 30 && read.day.work.merged === 2);
});

test("a project no kitchen of this computer cooks has no reading, and the command is not run", async () => {
  const { run, calls } = answering(0, output);
  assert.ok("sans" in (await readTheTokensOfProject({ locale: undefined, project: "parade", run })));
  assert.equal(calls.length, 0);
});

test("a command that fails or prints what the app does not know gives a reason and no number", async () => {
  for (const [code, text, errors] of [[2, "", "no such project"], [null, "", ""], [0, "not json", ""], [0, JSON.stringify({ day: period }), ""], [0, JSON.stringify({ day: period, week: { ...period, roles: { cook: 1 } } }), ""], [0, JSON.stringify({ day: period, week: { ...period, total: -1 } }), ""]] as const) {
    const read = await readTheTokensOfProject({ locale, project: "parade", run: answering(code, text, errors).run });
    assert.ok("sans" in read && read.sans !== "", `${code} ${text}`);
  }
  assert.match(JSON.stringify(await readTheTokensOfProject({ locale, project: "parade", run: answering(2, "", "no such project").run })), /exit 2.*no such project/);
});

test("the reading keeps the command's total and its work counts as they are", () => {
  const read = tokensOfCommandOutput(output);
  assert.ok("day" in read);
  assert.deepEqual(read.day, { roles: period.roles, noTicket: period.noTicket, total: 15, work: period.work });
});

test("the board reads the split of every ticket through the same launcher, and a failing command gives nothing", async () => {
  const ok = answering(0, "{}");
  assert.equal(await readTheTokensByTicket({ locale, project: "parade", run: ok.run })(), "{}");
  assert.deepEqual(ok.calls.map(({ args }) => args), [[join("/app/runtime", PRINCIPAL), "tokens", "parade", "--by-ticket"]]);
  assert.equal(ok.calls[0]?.env.BRIGADE_STATION_DIR, "/station");
  assert.equal(await readTheTokensByTicket({ locale, project: "parade", run: answering(null, "{}").run })(), undefined);
});
