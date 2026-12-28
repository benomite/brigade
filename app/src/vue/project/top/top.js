// @ts-check

/** @typedef {import("../../../board/epic-groups.ts").StateLine} StateLine */
/** @typedef {import("../../../board/epic-groups.ts").EpicGroups} EpicGroups */
/** @typedef {import("../../../board/epic-groups.ts").EpicEntry} EpicEntry */
/** @typedef {import("../../components/element/element.js").Fabrique} Fabrique */

import { roleMark } from "../../components/role-mark/role-mark.js";
const MAIN = { green: "Main is green.", checking: "Main is being checked.", red: "Main is red." };
/** @param {number} ms */
const ago = (ms) => (ms < 60_000 ? "just now" : ms < 3_600_000 ? `${Math.floor(ms / 60_000)} min ago` : ms < 172_800_000 ? `${Math.floor(ms / 3_600_000)} h ago` : `${Math.floor(ms / 86_400_000)} d ago`);
/** @param {Fabrique} doc @param {string} balise @param {string} className @param {string} text */
const made = (doc, balise, className, text) => Object.assign(doc.createElement(balise), { className, textContent: text });

/** @param {Fabrique} doc @param {StateLine | undefined} line @param {{ now: number, dim: boolean }} options */
export function setTheStateLine(doc, line, { now, dim }) {
  const said = line === undefined || line.unread ? ["This project could not be read."] : [
    line.cooks === 0 ? "No cook at work." : `${line.cooks} ${line.cooks === 1 ? "cook" : "cooks"} at work.`,
    ...(line.main === undefined ? [] : [MAIN[line.main]]),
    ...(line.images === undefined ? [] : [`${line.images.shown} of ${line.images.total} ${line.images.total === 1 ? "review" : "reviews"} in 24 h came with images.`]),
    ...(line.lastMerge === null ? [] : [`Last merge #${line.lastMerge.ticket}, ${ago(now - line.lastMerge.at)}.`]),
    ...(line.readAt === null ? [] : [dim ? `Last read at ${new Date(line.readAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}.` : `Read ${ago(now - line.readAt)}.`]),
  ];
  const element = made(doc, "p", "ligne-etat", said.join(" "));
  if (dim) element.dataset.attenuee = "";
  return element;
}

const OFF_THE_RAIL = "Add the fire label on GitHub to put it on the rail; the manager then splits it into tickets.";

/** @param {Fabrique} doc @param {EpicGroups} groups @param {(ticket: number) => void} open */
export function setTheEpicBand(doc, groups, open) {
  const band = made(doc, "div", "bande-epopees", "");
  const offTheRail = groups.offTheRail.map((epic) => ({ epic, cooks: 0, humanToo: false, reason: OFF_THE_RAIL }));
  /** @type {[string, EpicEntry[], (entry: EpicEntry) => HTMLElement[]][]} */
  const all = [
    ["Moving", groups.moving, ({ epic, cooks }) => {
      const bar = Object.assign(made(doc, "progress", "barre-epopee", ""), { max: Math.max(epic.children, 1), value: epic.done });
      return cooks === 0 ? [bar] : [bar, made(doc, "span", "epopee-info", `${cooks} ${cooks === 1 ? "cook" : "cooks"} at work`)];
    }],
    ["Waiting for a human", groups.waiting, ({ todo }) => [made(doc, "span", "epopee-a-faire", todo ?? "")]],
    ["Held", groups.held, ({ reason, holder }) => { const line = made(doc, "span", "epopee-ligne", ""); line.append(...(holder === undefined ? [] : [roleMark(doc, holder)]), made(doc, "span", "epopee-raison", reason ?? "")); return [line]; }],
    ["Not on the rail", offTheRail, ({ reason }) => [made(doc, "span", "epopee-raison", reason ?? "")]],
  ];
  for (const [name, entries, detail] of all.filter(([, entries]) => entries.length > 0)) {
    const group = made(doc, "section", "groupe-epopees", "");
    group.dataset.groupe = name;
    const list = doc.createElement("ul");
    list.append(...entries.map((entry) => {
      const item = doc.createElement("li");
      const title = made(doc, "button", "epopee-titre", `#${entry.epic.number} ${entry.epic.title.replace(/^epic\s*[:—-]\s*/i, "")}`);
      title.addEventListener("click", () => open(entry.epic.number));
      item.append(title, ...detail(entry));
      return item;
    }));
    group.append(made(doc, "h3", "", `${name} (${entries.length})`), list);
    band.append(group);
  }
  return band;
}
