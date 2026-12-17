// What main.ts wires for a project on GitLab (#5771), through the real client and a fake `fetch`: the token, the project's host picked from its `.brigade/kitchen.json`,
// the board's deliveries, the green of main, the settings change and its reading. main.ts itself needs Electron: its wiring is checked in its text.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import type { CallGitHub } from "../../src/account/board/client.ts";
import { readTheBoardOfRepository } from "../../src/board/read.ts";
import { codeHostOfFolder, gitlabClient, hostOfAnswers, hostOfBoard } from "../../src/code-host/of-project.ts";
import { proposeTheSetting } from "../../src/kitchen-settings-change.ts";
import { readConditional } from "../../src/board/rail-github.ts";
import { holdTheGreenOfMain } from "../../src/main-green-github.ts";
import { readProviders } from "../../../runtime/src/shared/providers.ts";

const PROJECT = "chef/parade";
const API = "/projects/chef%2Fparade";
const mr = (iid: number, state: string, extra: object = {}) => ({ iid, title: `#${iid + 1} — T`, description: `Closes #${iid + 1}`, state, source_branch: `cook/${iid + 1}-github`, target_branch: "main", sha: "s", web_url: `https://gitlab.com/${PROJECT}/-/merge_requests/${iid}`, created_at: "2026-12-15T09:00:00Z", updated_at: "2026-12-15T11:00:00Z", author: { username: "b" }, ...extra });
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });

// A GitLab behind `fetch`: it keeps what it was asked, with the headers.
function gitlab(answer: (method: string, path: string, body: unknown) => Response | undefined) {
  const seen: { method: string; path: string; token: string | null; body: unknown }[] = [];
  const fetchOf = (async (address: string, init: RequestInit) => {
    const path = String(address).slice("https://gitlab.com/api/v4".length), body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    seen.push({ method: String(init.method), path, token: new Headers(init.headers).get("PRIVATE-TOKEN"), body });
    return answer(String(init.method), path, body) ?? json({ message: "404 Not found" }, 404);
  }) as unknown as typeof fetch;
  return { seen, client: gitlabClient({ token: async () => "glpat-1", fetch: fetchOf }) };
}
const folderWith = (kitchen?: string) => {
  const folder = mkdtempSync(join(tmpdir(), "gitlab-wiring-"));
  if (kitchen !== undefined) (mkdirSync(join(folder, ".brigade")), writeFileSync(join(folder, ".brigade", "kitchen.json"), kitchen));
  return folder;
};

describe("the client and the project's host", () => {
  test("every request carries the token in PRIVATE-TOKEN, a write its JSON body; without a token none is sent", async () => {
    const fake = gitlab(() => json({ ok: true }));
    await fake.client.lire(`${API}/merge_requests`);
    await fake.client.ecrire("POST", `${API}/merge_requests`, { title: "t" });
    assert.deepEqual(fake.seen.map((one) => [one.method, one.token, one.body]), [["GET", "glpat-1", undefined], ["POST", "glpat-1", { title: "t" }]]);
    const bare: string[] = [];
    await gitlabClient({ token: async () => null, fetch: (async (_: string, init: RequestInit) => (bare.push(String(new Headers(init.headers).get("PRIVATE-TOKEN"))), json([]))) as unknown as typeof fetch }).lire("/x");
    assert.deepEqual(bare, ["null"]);
  });
  test("a project says its code host in .brigade/kitchen.json: GitLab only when it declares it, and the runtime serves the name", () => {
    assert.equal(codeHostOfFolder(folderWith('{"codeHost":"gitlab"}')), "gitlab");
    assert.equal(codeHostOfFolder(folderWith('{"codeHost":"github","ticketStore":"github"}')), "github");
    assert.equal(codeHostOfFolder(folderWith("{}")), "github");
    assert.equal(codeHostOfFolder(folderWith("not json")), "github");
    assert.equal(codeHostOfFolder(folderWith()), "github");
    assert.deepEqual(readProviders({ codeHost: "gitlab" }), { ticketStore: "github", codeHost: "gitlab" });
  });
});

describe("what main.ts reads and writes for a GitLab project", () => {
  test("the board: the open merge request is the delivery of a card in the pass, linked on gitlab.com", async () => {
    const fake = gitlab((_, path) => (path.startsWith(`${API}/merge_requests?state=opened`) ? json([mr(40, "opened")]) : path.startsWith(`${API}/merge_requests`) ? json([]) : undefined));
    const github: CallGitHub = async (path) => ({ status: 200, data: path.includes("/issues?") ? [{ number: 41, title: "Ticket 41", html_url: "https://github.com/chef/parade/issues/41", labels: [{ name: "fire" }, { name: "in-pass" }], body: "", created_at: "2026-12-14T09:00:00Z" }] : [] });
    const read = await readTheBoardOfRepository({ depot: PROJECT, appeler: github, hote: hostOfBoard("gitlab", PROJECT, fake.client) });
    assert.ok(read.lu, JSON.stringify(read));
    const card = (read.faits as { kitchenBoard?: { columns: { cards: { ticket: number; pr: unknown }[] }[] } }).kitchenBoard?.columns.flatMap((column) => column.cards).find((one) => one.ticket === 41);
    assert.deepEqual(card?.pr, { number: 40, url: `https://gitlab.com/${PROJECT}/-/merge_requests/40` });
    assert.ok(fake.seen.length > 0 && fake.seen.every((one) => one.token === "glpat-1" && one.path.startsWith(API)));
    assert.equal(hostOfBoard("github", PROJECT, fake.client), undefined);
  });
  test("a project with its tickets and its code on GitLab: the open merge request is the delivery of the card in the pass", async () => {
    const issue = { iid: 41, title: "Ticket 41", web_url: `https://gitlab.com/${PROJECT}/-/issues/41`, labels: ["fire", "in-pass"], description: "", created_at: "2026-12-14T09:00:00Z", state: "opened" };
    const fake = gitlab((_, path) => (path.startsWith(`${API}/merge_requests?state=opened`) ? json([mr(40, "opened")]) : path.startsWith(`${API}/merge_requests`) ? json([]) : undefined));
    const callGitLab: CallGitHub = async (path) => ({ status: 200, data: path.includes("/issues") && !path.includes("/notes") ? [issue] : [] });
    const read = await readTheBoardOfRepository({ depot: PROJECT, appeler: callGitLab, provider: "gitlab", hote: hostOfBoard("gitlab", PROJECT, fake.client) });
    assert.ok(read.lu, JSON.stringify(read));
    const card = (read.faits as { kitchenBoard?: { columns: { cards: { ticket: number; pr: unknown }[] }[] } }).kitchenBoard?.columns.flatMap((column) => column.cards).find((one) => one.ticket === 41);
    assert.deepEqual(card?.pr, { number: 40, url: `https://gitlab.com/${PROJECT}/-/merge_requests/40` });
  });
  test("a merge request with no address is linked by gitlabLinks", async () => {
    const fake = gitlab((_, path) => (path === `${API}/merge_requests?state=opened&per_page=100&page=1` ? json([mr(40, "opened", { web_url: undefined })]) : undefined));
    assert.deepEqual((await hostOfAnswers("gitlab", PROJECT, { lire: async () => assert.fail("GitHub") }, fake.client).openPulls()).map((one) => one.html_url), [`https://gitlab.com/${PROJECT}/-/merge_requests/40`]);
  });
  test("main's green is its last pipeline", async () => {
    const fake = gitlab((_, path) => (path === `${API}/repository/commits/main` ? json({ last_pipeline: { status: "failed", web_url: "https://gitlab.com/chef/parade/-/pipelines/9" } }) : undefined));
    const never: CallGitHub = async () => assert.fail("GitHub is not asked for a GitLab project");
    const green = holdTheGreenOfMain({ appeler: never, hoteDe: (repository) => hostOfAnswers("gitlab", repository, { lire: never }, fake.client) });
    assert.equal((await green.lire(PROJECT, true, "main"))?.etat, "red");
  });
  test("a settings change is read from GitLab and opened as a merge request", async () => {
    const fake = gitlab((method, path, body) => {
      if (method === "GET" && path === API) return json({ path_with_namespace: PROJECT, default_branch: "main", permissions: { project_access: { access_level: 30 } } });
      if (method === "GET" && path === `${API}/repository/branches/main`) return json({ commit: { id: "c0ffee" } });
      if (method === "GET" && path.startsWith(`${API}/repository/files/.brigade%2Fkitchen.json`)) return json({ file_name: "kitchen.json", file_path: ".brigade/kitchen.json", encoding: "base64", content: Buffer.from('{"codeHost":"gitlab"}').toString("base64"), last_commit_id: "lc1" });
      if (method === "POST" && path === `${API}/repository/branches`) return json({}, 201);
      if (method === "PUT" && path.startsWith(`${API}/repository/files/`)) return json({});
      if (method === "POST" && path === `${API}/merge_requests`) return json(mr(52, "opened", { source_branch: (body as { source_branch: string }).source_branch }), 201);
      return undefined;
    });
    const never: CallGitHub = async () => assert.fail("GitHub is not asked for a GitLab project");
    const host = hostOfAnswers("gitlab", PROJECT, { lire: never }, fake.client);
    const opened = await proposeTheSetting({ lire: never, ecrire: async () => assert.fail("GitHub is not written") }, PROJECT, "main", { key: "release", value: "chef" }, host);
    assert.equal(opened.pr, `https://gitlab.com/${PROJECT}/-/merge_requests/52`);
    assert.deepEqual(fake.seen.filter((one) => one.method !== "GET").map((one) => `${one.method} ${one.path.split("?")[0]}`), [`POST ${API}/repository/branches`, `PUT ${API}/repository/files/.brigade%2Fkitchen.json`, `POST ${API}/merge_requests`]);
  });
  test("a second GitHub read of main's state through the shared reader sends If-None-Match, and main.ts builds that reader once", async () => {
    const sent: Array<Record<string, string> | undefined> = [];
    const github: CallGitHub = async (path, headers) => {
      sent.push(headers);
      if (headers?.["If-None-Match"] !== undefined) return { status: 304, data: {} };
      return path.includes("/check-runs")
        ? { status: 200, data: { total_count: 1, check_runs: [{ status: "completed", conclusion: "success" }] }, etag: '"e1"' }
        : { status: 200, data: { total_count: 0, statuses: [] }, etag: '"e2"' };
    };
    const readOfGreen = readConditional(github, new Map());
    let now = 0;
    const green = holdTheGreenOfMain({ appeler: readOfGreen, maintenant: () => now, hoteDe: (repository) => hostOfAnswers("github", repository, { lire: readOfGreen }, gitlab(() => json({})).client) });
    assert.equal((await green.lire("o/r", true))?.etat, "green");
    assert.ok(sent.every((one) => one === undefined));
    now += 120_000;
    assert.equal((await green.lire("o/r", true))?.etat, "green");
    assert.ok(sent.some((one) => one?.["If-None-Match"] !== undefined));
    const main = readFileSync(join(import.meta.dirname, "../../src/main.ts"), "utf8");
    assert.equal(main.match(/readConditional\(callUnderBudget, new Map\(\)\)/g)?.length, 1);
    assert.match(main, /const readOfGreen = readConditional\(callUnderBudget, new Map\(\)\);\nconst greenOfMain = holdTheGreenOfMain\(\{ appeler: readOfGreen, hoteDe: [^\n]*lire: readOfGreen/);
  });
  test("main.ts hands the GitLab host to the board, the green of main, the settings' reading and their change", () => {
    const main = readFileSync(join(import.meta.dirname, "../../src/main.ts"), "utf8");
    assert.match(main, /gitlabClient\(\{ token: tokenOfGitLab \}\)/);
    assert.match(main, /hostOfBoard\(codeHostOfFolder\(project\.dossier\), repository, gitlab\)[\s\S]*?readTheBoardOfRepository\(\{[^\n]*\.\.\.\(host === undefined \? \{\} : \{ hote: host \}\)/);
    assert.match(main, /readTheBoardOfGitLab = async \(project: Project, repository: string\)[\s\S]*?hostOfBoard\(codeHostOfFolder\(project\.dossier\), repository, gitlab\)[\s\S]*?provider: "gitlab", \.\.\.\(host === undefined \? \{\} : \{ hote: host \}\)/);
    assert.match(main, /holdTheGreenOfMain\(\{[^\n]*hoteDe: \(repository\) => hostOfAnswers\(nameOfHostByRepository\.get\(repository\)/);
    assert.match(main, /nameOfHostByRepository\.set\(repository, codeHostOfFolder\(project\.dossier\)\)/);
    assert.match(main, /fichier: \(repository, path, branch\) => \(project === undefined \? githubHost\(repository, clientOfLabels\.lire\) : hostOfProject\(project, repository\)\)/);
    assert.match(main, /changeTheSetting\(\{[^\n]*hoteDe: hostOfProject \}\)/);
  });
});
