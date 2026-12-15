// Main est vert ? (#5278) : vert, en cours, rouge, ou rien ; jamais pendant la pause, ni hors du projet ouvert, au plus une fois par minute.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { holdTheGreenOfMain } from "../src/main-green-github.ts";
import { holdTheBudgetGitHub } from "../src/budget-github.ts";
import { readConditional } from "../src/board/rail-github.ts";
import type { AnswerGitHub, CallGitHub } from "../src/account/board/client.ts";

const run = (status: string, conclusion: string | null) => ({ status, conclusion });
const answers = (runs: unknown[], statuses: unknown[]): CallGitHub => async (path) =>
  path.includes("/check-runs") ? { status: 200, data: { total_count: runs.length, check_runs: runs } } : { status: 200, data: { total_count: statuses.length, statuses } };
const readWith = async (runs: unknown[], statuses: unknown[]) => (await holdTheGreenOfMain({ appeler: answers(runs, statuses) }).lire("o/r", true))?.etat;

describe("main est vert (#5278)", () => {
  test("tout fini et bon : vert", async () => assert.equal(await readWith([run("completed", "success"), run("completed", "skipped")], [{ state: "success" }]), "green"));
  test("un en cours : checking", async () => assert.equal(await readWith([run("completed", "success"), run("in_progress", null)], [{ state: "success" }]), "checking"));
  test("un statut en cours : checking", async () => assert.equal(await readWith([], [{ state: "pending" }]), "checking"));
  test("un échoué : red, même avec un en cours", async () => {
    assert.equal(await readWith([run("completed", "failure"), run("queued", null)], []), "red");
    assert.equal(await readWith([], [{ state: "error" }]), "red");
  });
  test("aucun check : rien", async () => assert.equal(await readWith([], []), null));
  test("une lecture ratée ou incomplète : rien", async () => {
    const failing: CallGitHub = async () => ({ status: 500, data: {} });
    assert.equal((await holdTheGreenOfMain({ appeler: failing }).lire("o/r", true))?.etat, null);
    const throwing: CallGitHub = async () => { throw new Error("offline"); };
    assert.equal((await holdTheGreenOfMain({ appeler: throwing }).lire("o/r", true))?.etat, null);
    const cut: CallGitHub = async (path) => (path.includes("/check-runs") ? { status: 200, data: { total_count: 150, check_runs: [run("completed", "success")] } } : { status: 200, data: { total_count: 0, statuses: [] } });
    assert.equal((await holdTheGreenOfMain({ appeler: cut }).lire("o/r", true))?.etat, null);
  });

  test("les deux chemins lus visent la branche de base du projet, HEAD sans elle", async () => {
    const paths: string[] = [];
    const spy: CallGitHub = async (p) => (paths.push(p), { status: 200, data: {} });
    await holdTheGreenOfMain({ appeler: spy }).lire("o/r", true, "epic/5275");
    assert.deepEqual(paths.sort(), ["/repos/o/r/commits/epic%2F5275/check-runs?per_page=100", "/repos/o/r/commits/epic%2F5275/status?per_page=100"]);
    paths.length = 0;
    await holdTheGreenOfMain({ appeler: spy }).lire("o/r", true);
    assert.ok(paths.every((p) => p.includes("/commits/HEAD/")));
  });

  test("rien pour un projet qui n'est pas ouvert", async () => {
    const paths: string[] = [];
    const green = holdTheGreenOfMain({ appeler: async (p) => (paths.push(p), { status: 200, data: {} }) });
    assert.equal(await green.lire("o/r", false), undefined);
    assert.deepEqual(paths, []);
  });

  test("au plus une lecture par minute, avec l'heure de la lecture", async () => {
    const clock = { t: Date.parse("2026-12-01T10:00:00Z") };
    let count = 0;
    const inner = answers([run("completed", "success")], []);
    const green = holdTheGreenOfMain({ appeler: async (p, h) => (count++, inner(p, h)), maintenant: () => clock.t });
    const first = await green.lire("o/r", true);
    assert.deepEqual(first, { etat: "green", luLe: "2026-12-01T10:00:00.000Z" });
    clock.t += 59_000;
    assert.deepEqual(await green.lire("o/r", true), first);
    assert.equal(count, 2);
    clock.t += 1_000;
    await green.lire("o/r", true);
    assert.equal(count, 4);
  });

  test("rien ne part pendant la pause du budget, le dernier résultat reste", async () => {
    const clock = { t: 0 };
    const budget = holdTheBudgetGitHub({ maintenant: () => clock.t });
    let count = 0;
    const inner = answers([run("completed", "success")], []);
    const green = holdTheGreenOfMain({ appeler: budget.appeler(async (p, h) => (count++, inner(p, h))), maintenant: () => clock.t });
    const first = await green.lire("o/r", true);
    await budget.appeler(async () => ({ status: 200, data: {}, limite: { restant: 0, total: 5000, repriseLe: 3_600_000 } }))("/x");
    const before = count;
    clock.t = 120_000;
    assert.deepEqual(await green.lire("o/r", true), first);
    assert.equal(count, before);
    assert.equal(await holdTheGreenOfMain({ appeler: budget.appeler(inner), maintenant: () => clock.t }).lire("o/r", true), undefined);
    assert.equal(count, before);
  });

  test("l'ETag repart, et un 304 rend la réponse gardée", async () => {
    const sent: Array<Record<string, string> | undefined> = [];
    const body = { total_count: 1, check_runs: [run("completed", "success")] };
    const call: CallGitHub = async (path, headers) => {
      sent.push(headers);
      if (headers?.["If-None-Match"] !== undefined) return { status: 304, data: null };
      return { status: 200, data: path.includes("/check-runs") ? body : { total_count: 0, statuses: [] }, etag: `"e-${path.includes("/check-runs")}"` } satisfies AnswerGitHub;
    };
    const clock = { t: 0 };
    const green = holdTheGreenOfMain({ appeler: readConditional(call, new Map()), maintenant: () => clock.t });
    await green.lire("o/r", true);
    clock.t = 60_000;
    assert.equal((await green.lire("o/r", true))?.etat, "green");
    assert.deepEqual(sent.slice(2).map((h) => h?.["If-None-Match"]).sort(), ['"e-false"', '"e-true"']);
  });
});
