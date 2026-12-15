// #5611: like projet-5580-attente, the Ready card « Login by magic link » (`try:1`) had its take fail: the kitchen's last word on
// it says why, so the card says `Take failed` and why under its title, never Cooking.
import type { Facts } from "../../../app/src/facts.ts";
import { withWhatAwaitingTheChef } from "../../../app/src/board/wait-of-chef.ts";
import type { CallGitHub, AnswerGitHub } from "../../../app/src/account/board/client.ts";
import { readTheBoardOfRepository } from "../../../app/src/board/read.ts";
import { statusOfBoard } from "../../../app/src/board/rail.ts";
import { configuration, cuisine, demarrage, type Ecran, MAINTENANT, type Rendu } from "./commun.ts";
import { PROJETS, RENDUS } from "./cuisine-figee.ts";

const DEPOT = "chef/parade";
const ok = (data: unknown): AnswerGitHub => ({ status: 200, data });
const issue = (number: number, title: string, labels: string[]) => ({ number, title, html_url: `https://github.com/${DEPOT}/issues/${number}`, created_at: "2026-10-13T08:00:00Z", labels: labels.map((name) => ({ name })), body: "" });
const pr = (number: number, ticket: number, title: string, extra: object = {}) => ({ number, title: `#${ticket} — ${title}`, html_url: `https://github.com/${DEPOT}/pull/${number}`, created_at: "2026-10-13T09:30:00Z", updated_at: MAINTENANT, head: { ref: `cook/${ticket}-github` }, body: `Closes #${ticket}`, ...extra });
const OUVERTES = [
  issue(31, "Export the journal as CSV", ["prio:2"]),
  issue(30, "Fix the release script", ["fire", "prio:0"]),
  issue(32, "Login by magic link", ["fire", "try:1", "model:sonnet", "effort:medium"]),
  issue(33, "PDF export of the invoices", ["fire", "taken", "model:sonnet", "effort:medium"]),
  issue(34, "SIRET validation", ["fire", "in-pass", "try:1", "model:sonnet", "effort:medium"]),
  issue(35, "Free tier: keep the CSV export?", ["fire", "parked:chef", "try:1", "try:2", "try:3"]),
  issue(36, "Cooks cannot run the e2e suite", ["fire", "parked", "prio:0"]),
];
const appeler: CallGitHub = async (chemin) => {
  if (chemin === `/repos/${DEPOT}/contents/.brigade/kitchen.json`) return ok({ type: "file", content: Buffer.from('{"risk": []}').toString("base64") });
  if (chemin.startsWith(`/repos/${DEPOT}/issues?state=open`)) {
    const label = /[?&]labels=([^&]+)/.exec(chemin)?.[1];
    return ok(label === undefined ? OUVERTES : OUVERTES.filter(({ labels }) => labels.some(({ name }) => name === decodeURIComponent(label))));
  }
  if (chemin.startsWith(`/repos/${DEPOT}/issues?state=closed`)) return ok([]);
  if (chemin.startsWith(`/repos/${DEPOT}/pulls?state=open`)) return ok([pr(40, 34, "SIRET validation")]);
  if (chemin.startsWith(`/repos/${DEPOT}/pulls?state=closed`)) return ok([pr(38, 36, "The append-only journal", { merged_at: "2026-10-13T09:00:00Z" })]);
  if (/\/pulls\/\d+$/.test(chemin)) return ok({ additions: 120, deletions: 14, created_at: "2026-10-13T09:30:00Z" });
  if (chemin === `/repos/${DEPOT}`) return ok({ default_branch: "main", permissions: { push: true } });
  if (chemin.includes("/check-runs")) return ok({ check_runs: [{ conclusion: "success" }] });
  if (/\/issues\/35\/comments/.test(chemin)) return ok([{ id: 9, body: "Parked for the chef: the third refusal — the ticket does not say whether the free tier keeps the CSV export.", author_association: "OWNER", created_at: "2026-10-13T09:50:00Z" }]);
  if (/\/issues\/32\/timeline/.test(chemin)) return ok([{ event: "labeled", label: { name: "fire" }, created_at: "2026-10-13T08:10:00Z" }, { event: "commented", body: "The take failed (try 1/3): the kitchen could not prepare the ticket's repository: fatal: empty string is not a valid pathspec. please use . instead if you meant to match all paths", author_association: "OWNER", created_at: "2026-10-13T09:40:00Z" }]);
  if (/\/issues\/36\/timeline/.test(chemin)) return ok([{ event: "labeled", label: { name: "parked" }, created_at: "2026-10-13T08:30:00Z" }]);
  if (/\/issues\/36\/comments/.test(chemin)) return ok([{ id: 11, body: "The kitchen's supervisor: Parked: for the cook of benomite/brigade: a Playwright browser on cook stations (benomite/brigade#5541); follow up on 2026-10-15", author_association: "OWNER", created_at: "2026-10-13T08:30:00Z" }]);
  if (/\/issues\/\d+\/(comments|events)/.test(chemin)) return ok([]);
  return { status: 404, data: { message: "Not Found" } };
};

const lu = await withWhatAwaitingTheChef(await readTheBoardOfRepository({ depot: DEPOT, appeler, maintenant: () => new Date(MAINTENANT) }), appeler);
if (!lu.lu) throw new Error(lu.raison);
const parade: Rendu = { ...(RENDUS.parade as Rendu), facts: lu.faits as unknown as Facts, status: statusOfBoard(lu) };

export const ecran: Ecran = {
  dit: "The board of « parade »: a Ready card whose take failed says `Take failed` and why under its title (#5611)",
  largeur: 2000,
  hauteur: 620,
  etapes: [{ cliquer: '#projets > button[title^="parade — "]' }],
  donnees: () => ({ maintenant: MAINTENANT, reponses: { demarrage: demarrage(configuration(PROJETS)) }, envois: cuisine({ ...RENDUS, parade }) }),
};
