// Comme espace-projet-cuisine-neuve, avec une carte seulement `parked` à côté de la carte `parked:chef` (#4543).
import { ecranDeParade, issue } from "./espace-projet-cuisine-neuve.ts";

export const ecran = await ecranDeParade(
  "L'espace de « parade », un projet de la nouvelle cuisine : son kanban lu des labels GitHub seuls — une carte parked:chef rouge en tête de Parked, une carte seulement parked à côté (#4543)",
  [
    issue(31, "Export the journal as CSV", ["prio:2"]),
    issue(32, "Login by magic link", ["fire", "model:sonnet", "effort:medium"]),
    issue(33, "PDF export of the invoices", ["fire", "taken", "model:sonnet", "effort:medium"]),
    issue(34, "SIRET validation", ["fire", "in-pass", "try:1", "model:sonnet", "effort:medium"]),
    issue(35, "Free tier: keep the CSV export?", ["fire", "parked:chef", "try:1", "try:2", "try:3"]),
    issue(36, "Dark mode for the journal", ["fire", "parked", "try:1"]),
  ],
  () => undefined,
);
