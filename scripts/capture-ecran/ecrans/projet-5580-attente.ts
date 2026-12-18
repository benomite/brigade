// #5580: like espace-projet-cuisine-neuve-chef, the card only `parked` is `prio:0` and parked by the supervisor for another
// project's cook: it reads as waiting first (who, for what, the follow-up date), its priority only as `prio 0 when back`.
import { ecranDeParade, issue, ok } from "./espace-projet-cuisine-neuve.ts";

export const OUVERTES = [
  issue(31, "Export the journal as CSV", ["prio:2"]),
  issue(30, "Fix the release script", ["fire", "prio:0"]),
  issue(32, "Login by magic link", ["fire", "model:sonnet", "effort:medium"]),
  issue(33, "PDF export of the invoices", ["fire", "taken", "model:sonnet", "effort:medium"]),
  issue(34, "SIRET validation", ["fire", "in-pass", "try:1", "model:sonnet", "effort:medium"]),
  issue(35, "Free tier: keep the CSV export?", ["fire", "parked:chef", "try:1", "try:2", "try:3"]),
  issue(36, "Cooks cannot run the e2e suite", ["fire", "parked", "prio:0"]),
];
// The card parked by the supervisor: when it was parked, and the kitchen's word on what it waits for.
export const attente = (chemin: string) => {
  if (/\/issues\/36\/timeline/.test(chemin)) return ok([{ event: "labeled", label: { name: "parked" }, created_at: "2026-10-13T08:30:00Z" }]);
  if (/\/issues\/36\/comments/.test(chemin)) return ok([{ id: 11, body: "The kitchen's supervisor: Parked: for the cook of benomite/brigade: a Playwright browser on cook stations (benomite/brigade#5541); follow up on 2026-10-15", author_association: "OWNER", created_at: "2026-10-13T08:30:00Z" }]);
  return undefined;
};

export const ecran = await ecranDeParade(
  "The board of « parade »: a prio:0 card parked for another project's cook reads as waiting — who, for what, the follow-up date —, its priority only as a tag (#5580)",
  OUVERTES,
  attente,
);
