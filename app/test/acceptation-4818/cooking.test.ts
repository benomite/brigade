// #4818 — the home and the tab bar say what GitHub says, never "no station" or "offline": with a fake GitHub whose board has a
// `taken` card (#3), the home's line says the project is cooking and the tab bar says `cooking`.
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test, type TestContext } from "node:test";
import { forTheBar } from "../../src/bar.ts";
import { EXAMPLE } from "../../src/config.ts";
import { PALETTE } from "../../src/colors.ts";
import { holdFacts } from "../../src/facts.ts";
import { actionsOfCard } from "../../src/card-actions.ts";
import { HEADINGS } from "../../src/tabs.ts";
import { EFFORTS, MODELS } from "../../src/projects/projects.ts";
import { withWhatAwaitingTheChef } from "../../src/board/wait-of-chef.ts";
import { clientGitHub, type Send, type AnswerGitHub } from "../../src/board/client.ts";
import { tokenOfGh } from "../../src/board/token-gh.ts";
import { holdHome } from "../../src/home.ts";
import { readTheBoardOfRepository, type BoardRead } from "../../src/board/read.ts";
import type { Terminal } from "../../src/terminals.ts";
import { type Fake, playTheVue, repos } from "../helpers/false-vue.ts";

const REPOSITORY = "acme/parade";
const PROJECT = "parade";
const NOW = "2026-11-26T12:00:00.000Z";
const TOKEN = "gho_chef4482";
const WITHOUT_SH = process.platform === "win32" ? "the fake `gh` is an sh script, which Windows does not run" : false;
const issueUrl = (n: number) => `https://github.com/${REPOSITORY}/issues/${n}`;
const prUrl = (n: number) => `https://github.com/${REPOSITORY}/pull/${n}`;

// The workstation's `gh`: `gh auth token` says the chef's token; nothing else is asked of it.
function fakeGh(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "brigade-4482-gh-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const gh = join(dir, "gh");
  writeFileSync(gh, `#!/bin/sh\n[ "$1 $2" = "auth token" ] || exit 9\nprintf '%s\\n' '${TOKEN}'\n`);
  chmodSync(gh, 0o755);
  return gh;
}

// The kitchen's state, in its labels (runtime/src/kitchen/kitchen.ts): #1 in the backlog, #2 ready, #3 taken by a cook, #4
// delivered by PR #40 after one refusal, #5 parked for the chef after three, #6 served by PR #38 an hour ago.
function world(t: TestContext) {
  const ok = (data: unknown, status = 200): AnswerGitHub => ({ status, data });
  const issue = (number: number, title: string, labels: string[]) => ({ number, title, html_url: issueUrl(number), created_at: "2026-11-25T09:00:00Z", labels: labels.map((name) => ({ name })), body: "" });
  const pr = (number: number, ticket: number, extra: object) => ({ number, title: `#${ticket} — ticket ${ticket}`, html_url: prUrl(number), head: { ref: `cook/${ticket}-github` }, body: `Closes #${ticket}`, updated_at: NOW, ...extra });
  const open = [
    issue(1, "Export the journal as CSV", []),
    issue(2, "Login by magic link", ["fire", "model:sonnet", "effort:medium"]),
    issue(3, "PDF export of the invoices", ["fire", "taken"]),
    issue(4, "SIRET validation", ["fire", "in-pass", "try:1"]),
    issue(5, "Free tier: keep the CSV export?", ["fire", "parked:chef", "try:1", "try:2", "try:3"]),
  ];
  const reads: string[] = [];
  const read: Send = async (address, headers) => {
    if (headers.Authorization !== `Bearer ${TOKEN}`) return ok({ message: "Requires authentication" }, 401);
    const path = address.replace("https://api.github.com", "");
    reads.push(path);
    if (path === `/repos/${REPOSITORY}/contents/.brigade/kitchen.json`) return ok({ type: "file", content: Buffer.from('{"risk": ["runtime/"]}').toString("base64") });
    if (path.startsWith(`/repos/${REPOSITORY}/issues?state=open`)) return ok(open);
    if (path.startsWith(`/repos/${REPOSITORY}/pulls?state=open`)) return ok([pr(40, 4, {})]);
    if (path.startsWith(`/repos/${REPOSITORY}/pulls?state=closed`)) return ok([pr(38, 6, { title: "#6 — The append-only journal", merged_at: "2026-11-26T11:00:00Z" })]);
    if (path === `/repos/${REPOSITORY}`) return ok({ default_branch: "main", permissions: { push: true } });
    if (/\/issues\/5\/comments/.test(path)) return ok([{ id: 9, body: "Parked for the chef: three refusals.", author_association: "OWNER", created_at: "2026-11-26T10:00:00Z" }]);
    if (/\/issues\?/.test(path) || /\/issues\/\d+\/comments/.test(path)) return ok([]);
    return ok({ message: "Not Found" }, 404);
  };
  return { appeler: clientGitHub({ jeton: tokenOfGh({ gh: fakeGh(t), delaiMs: 60_000 }), envoyer: read }), reads };
}


const SECOND: Terminal = { id: 1, projet: PROJECT, genre: "second", titre: "second · claude", note: "session neuve", arrete: false };
const start = () => ({
  configuration: forTheBar({ chemin: "/tmp/app.json", projets: [{ nom: PROJECT, dossier: "/tmp/parade" }] }, () => true),
  palette: PALETTE, exemple: EXAMPLE, rubriques: HEADINGS,
  gestes: {},
  calibrage: { modeles: MODELS, efforts: EFFORTS },
});

describe("#4818 — a project with a taken card is cooking, whatever its stations say", { skip: WITHOUT_SH }, () => {
  test("the home's line says the project is cooking, not `no station`", async (t) => {
    const { appeler: call } = world(t);
    const readOne = (await withWhatAwaitingTheChef(await readTheBoardOfRepository({ depot: REPOSITORY, appeler: call, maintenant: () => new Date(NOW) }), call)) as BoardRead;
    assert.ok(readOne.lu, JSON.stringify(readOne));
    const home = holdHome({ projets: () => [{ nom: PROJECT }] });
    const seen = home.faits({ projet: PROJECT, a: NOW, sorties: [{ commande: "facts", texte: JSON.stringify(readOne.faits) }] } as never);
    const line = seen?.projets[0] ?? assert.fail("no line");
    assert.match(line.dit, /1 cooking/);
    assert.doesNotMatch(`${line.dit} ${line.survol}`, /no station|nothing is read/);
  });

  test("the tab bar says `cooking`, never `offline`", async (t) => {
    const { appeler: call } = world(t);
    const readOne = (await withWhatAwaitingTheChef(await readTheBoardOfRepository({ depot: REPOSITORY, appeler: call, maintenant: () => new Date(NOW) }), call)) as BoardRead;
    const facts = holdFacts();
    const receivedOne = facts.recevoir({ projet: PROJECT, demande: 0, a: NOW, sorties: [{ commande: "facts", texte: JSON.stringify(readOne.faits) }] });
    const vue = await playTheVue({ demarrage: start, espace: () => [SECOND], ouvrirIssue: () => true, ouvrirPr: () => true, gestesDeFiche: (cardItem) => actionsOfCard(cardItem) });
    (vue.element("projets").children.at(1) ?? assert.fail("no project entry")).click();
    await repos();
    vue.dire("surFaits", { ...receivedOne, demande: vue.dernier("faits")[0] as number });
    await repos();
    const label = vue.element("etiquette-de-station");
    assert.equal(label.hidden, false);
    assert.equal(label.textContent, "cooking");
    assert.doesNotMatch(label.textContent, /offline/);
  });
});
