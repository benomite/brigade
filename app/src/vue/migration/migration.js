// @ts-check
// The shared list's first preparation (shared-list/migration.ts), grouped (docs/captures/5361/direction.md): the projects that
// are ready, then, in a yellow group, the ones this computer cannot read, each with its 404. A small tag says where each
// came from. Confirming creates the gist and moves no project to another station; cancelling writes nothing.
import { buttonAction } from "../bricks.js";
import { THIS_COMPUTER } from "../lexicon.js";

/** @typedef {import("../bricks.js").Fabrique} Fabrique */
/** @typedef {import("../../shared-list/migration.ts").Plan} Plan */

/** @type {Record<string, string>} */
const TAGS = { computer: THIS_COMPUTER, station: "this station", phone: "phone list" };

/** @param {Fabrique} doc @param {string} title @param {Array<{ repository: string, reason?: string, sources: string[] }>} rows @param {string} [kind] */
function group(doc, title, rows, kind = "pret") {
  const section = doc.createElement("section");
  section.className = `groupe-migration ${kind}`;
  const heading = doc.createElement("h3");
  heading.textContent = `${title} (${rows.length})`;
  const list = doc.createElement("ul");
  for (const { repository, reason, sources } of rows) {
    const row = doc.createElement("li");
    row.append(repository);
    for (const source of sources) {
      const tag = doc.createElement("span");
      tag.className = "etiquette-migration";
      tag.textContent = TAGS[source] ?? source;
      row.append(" ", tag);
    }
    if (reason !== undefined) row.append(` — ${reason}`);
    list.append(row);
  }
  section.append(heading, list);
  return section;
}

/** @param {HTMLElement} place @param {Fabrique} doc @param {{ migration: () => Promise<Plan | null>, migrationConfirmee: () => Promise<{ refus: string } | undefined>, migrationAnnulee: () => Promise<void> }} bridge */
export async function holdMigration(place, doc, bridge) {
  const plan = await bridge.migration().catch(() => null);
  if (plan === null || plan === undefined) return;
  const close = () => {
    place.hidden = true;
    place.replaceChildren();
  };
  const refusal = doc.createElement("p");
  const intro = doc.createElement("p");
  intro.textContent = `Brigade prepared your list of projects from ${THIS_COMPUTER}, this station and your phone's list. Confirming creates your shared list. It does not move any project to another station, and your old lists stay as they are.`;
  const confirm = buttonAction(doc, "Confirm the list", () => void bridge.migrationConfirmee().then((refused) => (refused === undefined ? close() : (refusal.textContent = `Nothing was created: ${refused.refus}`))), { recommande: true });
  const cancel = buttonAction(doc, "Not now", () => void bridge.migrationAnnulee().then(close), { sorte: "discret" });
  place.replaceChildren(
    intro,
    ...plan.notes.map((note) => Object.assign(doc.createElement("p"), { textContent: note, className: "groupe-migration illisible" })),
    group(doc, "Ready", plan.ready),
    ...(plan.unreadable.length === 0 ? [] : [group(doc, "Cannot be read", plan.unreadable, "illisible")]),
    refusal,
    confirm,
    cancel,
  );
  place.hidden = false;
}
