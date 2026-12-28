// @ts-check
// The Settings page of a project, in two parts (docs/design.md, spec 7.5): "In this app" (the label in the bar, the two colors,
// the menu bar or notification area: each applies as soon as it changes) and "In the repository" (the project sheet, with its
// `Save`), then `Remove from the app…`, last, with its confirmation. Every row is components/setting; skin: `settings.css`.
// The page holds what it shows and nothing else: the view gives it the open project, the bridge and what it reads (`options`).

import { folded, hover } from "../bricks.js";
import { button as buttonOfTheFamily } from "../components/button/button.js";
import { lineError } from "../components/line-error/line-error.js";
import { rowOfSetting as rowOfTheFamily } from "../components/setting/setting.js";
import { toggleSwitch } from "../components/switch/switch.js";
import { mountTheCardProject } from "../card-project/mount-card-project.js";
import { rowsOfKitchenSettings } from "../kitchen-settings/kitchen-settings.js";
import { levelOf } from "../levels.js";
import { CANCEL, NOT_STILL, YES } from "../lexicon.js";

/** @typedef {import("../../bar.ts").Shown["projets"][number]} Project */
/** @typedef {import("../../removal.ts").Opinion} Opinion */

/**
 * @param {any} doc
 * @param {{ pont: any, projet: () => Project | undefined, configuration: () => import("../../bar.ts").Shown, palette: () => readonly { nom: string, valeur: string }[], poste: () => { mac: boolean }, telephone: () => any, avis: (said: Opinion) => void }} options
 */
export function holdTheSettings(doc, { pont: brigade, projet: current, configuration, palette, poste: workstation, telephone: phone, avis: say }) {
  /** @param {string} id */
  const at = (id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const colors = at("couleurs");
  const acronym = at("sigle");
  const menuBar = at("barre-de-menus");
  const removal = at("retrait");
  const sheet = at("fiche-du-projet");
  const repositoryGroup = at("reglages-projet");
  const kitchenGroup = at("reglages-cuisine");
  const kitchenRows = at("reglages-lus");
  // Each refusal is for its project: it is read under its row, and forgotten when another project opens.
  let removalAsked = "";
  let notRemoved = { projet: "", refus: "" };
  let colorRefused = { projet: "", refus: "" };
  let palettesOpen = { projet: "", roles: new Set() };
  let acronymRefused = { projet: "", refus: "" };
  let menuBarRefused = "";
  let iconRefused = "";

  /** @param {string} text */
  const refusal = (text) => (text === "" ? [] : [lineError(doc, text, "", { classe: "dit refus" })]);
  /** @param {string} tag @param {string} text */
  const block = (tag, text) => Object.assign(doc.createElement(tag), { textContent: text });
  /** @param {string} name @param {(Node | string)[]} value @param {HTMLElement[]} control @param {HTMLElement[]} [below] @param {{ cle: string, niveau: HTMLElement }} [key] */
  const row = (name, value, control, below = [], key) => rowOfTheFamily(doc, { nom: name, valeur: value, controle: control, dessous: below, ...key });

  // A color written: the main process writes it into the projects file and it comes back by `surConfiguration`. Refused, the reason is read under it.
  /** @param {Project} project @param {"onglet" | "accent"} role @param {string} color a palette color by its name, or a free `#rrggbb` */
  async function colorIn(project, role, color) {
    colorRefused = { projet: project.nom, refus: (await brigade.colorer(project.nom, role, color)) ?? "" };
    const fresh = current();
    if (fresh?.nom === project.nom) setColors(fresh);
  }

  // One row per role: the color worn, and folded behind `Change`, a dot per palette color and the system picker for a free color, shown pressed at
  // the end of the palette (it is what the app offers, not what it requires); a choice folds it again. Too close to a state color, to cream or to
  // another project's, or dark under the ink, it stays, and a line under its row says which (colors.ts, `proches`).
  /** @param {Project} project */
  function setColors(project) {
    if (colorRefused.projet !== project.nom) colorRefused = { projet: "", refus: "" };
    if (palettesOpen.projet !== project.nom) palettesOpen = { projet: project.nom, roles: new Set() };
    colors.hidden = false;
    /** @param {"onglet" | "accent"} role @param {string} wording */
    const rowOfRole = (role, wording) => {
      const scope = project.couleurs?.[role];
      const named = palette().find(({ valeur: value }) => value === scope)?.nom;
      /** @param {string} color */
      const choose = (color) => {
        palettesOpen.roles.delete(role);
        void colorIn(project, role, color);
      };
      /** @param {string} label @param {() => void} gesture @param {string} value */
      const dot = (label, gesture, value) => {
        const created = doc.createElement("button");
        created.addEventListener("click", gesture);
        created.className = "teinte";
        created.style.setProperty("--teinte", value);
        created.title = created.ariaLabel = label;
        created.ariaPressed = String(value === scope);
        return created;
      };
      const dots = palette().map(({ nom: name, valeur: value }) => dot(`${wording}: ${name}`, () => choose(name), value));
      if (scope !== undefined && named === undefined) dots.push(Object.assign(dot(`${wording}: ${scope}, your own color`, () => {}, scope), { disabled: true }));
      const free = doc.createElement("input");
      free.type = "color";
      free.value = scope ?? palette()[0]?.valeur ?? "";
      free.title = free.ariaLabel = `${wording}: another color…`;
      free.addEventListener("change", () => choose(free.value));
      const other = doc.createElement("label");
      other.className = "libre";
      other.append(free, "other…");
      const palettes = doc.createElement("span");
      palettes.className = "rangee";
      palettes.append(...dots, other);
      const change = folded(doc, { titre: "Change", resume: "", ouvert: palettesOpen.roles.has(role), basculer: (opened) => void (opened ? palettesOpen.roles.add(role) : palettesOpen.roles.delete(role)) }, [palettes]);
      const worn = doc.createElement("span");
      worn.className = "teinte-portee";
      if (scope !== undefined) worn.style.setProperty("--teinte", scope);
      const near = project.proches?.[role];
      return row(wording, [...(scope === undefined ? [] : [worn]), block("span", scope === undefined ? NOT_STILL("color") : (named ?? scope))], [change], near === undefined ? [] : refusal(`${wording}: ${near}`), { cle: "couleurs", niveau: levelOf(doc, "couleurs") });
    };
    colors.replaceChildren(rowOfRole("onglet", "Tab, in the bar"), rowOfRole("accent", "Accent, in the space"), ...refusal(colorRefused.refus));
  }

  // The label of the project: the one its tile writes, derived from its name or yours, and the field to write it in. It leaves as soon as the
  // field changes; emptied, or by "back to its name", the tile takes the one the app derives. Refused, the reason is read under the row.
  /** @param {Project} project @param {string | null} wanted */
  async function abbreviate(project, wanted) {
    acronymRefused = { projet: project.nom, refus: (await brigade.changerSigle(project.nom, wanted)) ?? "" };
    const fresh = current();
    if (fresh?.nom === project.nom) setAcronym(fresh);
  }
  /** @param {Project} project */
  function setAcronym(project) {
    if (acronymRefused.projet !== project.nom) acronymRefused = { projet: "", refus: "" };
    acronym.hidden = false;
    const field = doc.createElement("input");
    field.className = "mono";
    field.value = project.sigle ?? "";
    field.placeholder = project.etiquette;
    field.autocomplete = "off";
    field.spellcheck = false;
    field.title = field.ariaLabel = "your label for its tile: 3 characters at most; empty, the app derives one from its name";
    field.addEventListener("change", () => void abbreviate(project, field.value.trim() === "" ? null : field.value));
    const back = buttonOfTheFamily(doc, "back to its name", () => void abbreviate(project, null));
    const isWorth = block("span", project.etiquette);
    isWorth.className = "mono";
    acronym.replaceChildren(row("Label in the bar", [isWorth, ` · ${project.sigle === undefined ? "from its name" : "yours"}`], project.sigle === undefined ? [field] : [field, back], refusal(acronymRefused.refus), { cle: "sigle", niveau: levelOf(doc, "sigle") }));
  }

  // The kitchen's state in the Mac's menu bar, Windows' notification area: a row of yours, the same in every project's Settings, for the whole app.
  // A switch sets or removes it. The phone has none.
  function setMenuBar() {
    if (phone() !== undefined || brigade.changerBarreDeMenus === undefined) {
      menuBar.hidden = true;
      return menuBar.replaceChildren();
    }
    menuBar.hidden = false;
    const lit = configuration().barreDeMenus !== false;
    const or = workstation().mac ? "menu bar" : "notification area";
    const flip = toggleSwitch(doc, { texte: lit ? "on" : "off", allume: lit, libelle: `Show the kitchen's state in the ${or}` }, async (wantedOne) => {
      menuBarRefused = (await brigade.changerBarreDeMenus?.(wantedOne)) ?? "";
      setMenuBar();
    });
    const help = `how many cooks are working and how many questions wait for you ("3 cooking · 1 for you") in the ${or}; a click lists the questions, and opens the app on the one you pick. For the whole app, not this project only`;
    menuBar.replaceChildren(row(workstation().mac ? "Menu bar" : "Notification area", [block("span", lit ? "shown" : "hidden"), hover(doc, help)], [flip], refusal(menuBarRefused || (lit ? iconRefused : "")), { cle: "barre-de-menus", niveau: levelOf(doc, "barre-de-menus") }));
  }
  // What keeps the background icon from showing (main.ts, `iconeDeFond`), read every minute; empty, nothing hinders it.
  async function readTheIcon() {
    const said = (await brigade.iconeDeFond?.()) ?? "";
    if (said === iconRefused) return;
    iconRefused = said;
    setMenuBar();
  }

  // `Remove from the app…` takes the project out of the sidebar; nothing goes to its station (the button's hover says so). A click asks a
  // "yes" first: no removal by a stray click. Refused, the reason is read under the row.
  /** @param {Project} project @param {import("../../removal.ts").Removal | undefined} pose */
  function setRemoval(project, pose) {
    // The chef may have changed space while the main process answered.
    if (current()?.nom !== project.nom) return;
    removal.hidden = pose === undefined;
    if (pose === undefined) return removal.replaceChildren();
    if (removalAsked !== project.nom) removalAsked = "";
    if (notRemoved.projet !== project.nom) notRemoved = { projet: "", refus: "" };
    const { libelle: wording, lignes: lines } = pose.retirer;
    const ask = buttonOfTheFamily(doc, `${wording}…`, () => ((removalAsked = project.nom), setRemoval(project, pose)), { sorte: "danger" });
    ask.title = lines.join("\n");
    const yes = buttonOfTheFamily(doc, YES(`remove “${project.nom}” from the app`), () => void remove(project), { sorte: "danger" });
    const no = buttonOfTheFamily(doc, CANCEL, () => ((removalAsked = ""), setRemoval(project, pose)), { sorte: "discret" });
    removal.replaceChildren(row("Remove this project from the app's sidebar", [], removalAsked === project.nom ? [yes, no] : [ask], refusal(notRemoved.refus)));
  }
  /** @param {Project} project */
  async function readRemoval(project) {
    setRemoval(project, await brigade.retrait(project.nom));
  }
  // The "yes": the project leaves the app. Removed, it has already left the bar by `surConfiguration`; refused, the reason is under its row.
  /** @param {Project} project */
  async function remove(project) {
    const rendered = await brigade.retirerDeLApp(project.nom);
    removalAsked = "";
    if ("avis" in rendered) return say(rendered.avis);
    notRemoved = { projet: project.nom, refus: rendered.refus };
    await readRemoval(project);
  }

  // What the kitchen applies to the project, read on its base branch: only for the project still open when the answer comes. A change
  // is proposed by a pull request: the rows keep the base branch's value, and say under the row what was proposed.
  /** @type {import("../kitchen-settings/kitchen-settings.js").ShownSettings | undefined} */
  let kitchenRead;
  /** @type {Map<string, any>} */
  let kitchenStates = new Map();
  /** @type {Map<string, Map<string, any>>} */
  const statesOfProjects = new Map();
  /** @param {Project} project */
  function drawKitchenSettings(project) {
    if (kitchenRead === undefined) return;
    kitchenRows.replaceChildren(
      ...rowsOfKitchenSettings(doc, kitchenRead, {
        etats: kitchenStates,
        ouvrir: (url) => void brigade.ouvrirLaProposition(url),
        changer: (change) => void proposeKitchenSetting(project, change),
      }),
    );
  }
  /** @param {Project} project @param {{ key: string, value: string | string[] }} change */
  async function proposeKitchenSetting(project, change) {
    if (kitchenStates.get(change.key)?.enCours !== undefined) return;
    kitchenStates.set(change.key, { enCours: "opening the pull request…" });
    drawKitchenSettings(project);
    const states = kitchenStates;
    /** @type {any} */
    let rendered;
    try {
      rendered = (await brigade.changerUnReglageDeLaCuisine?.(project.nom, change)) ?? { refus: "nothing was proposed: nothing was sent" };
    } catch (error) {
      rendered = { refus: "nothing was proposed: nothing was sent", detail: error instanceof Error ? error.message : String(error) };
    }
    states.set(change.key, "pr" in rendered ? { pr: rendered.pr, numero: rendered.numero, valeur: "the new value" } : rendered);
    if (current()?.nom === project.nom && states === kitchenStates) drawKitchenSettings(project);
  }
  /** @param {Project} project */
  async function readKitchenSettings(project) {
    kitchenGroup.hidden = true;
    kitchenRows.replaceChildren();
    if (brigade.reglagesDeLaCuisine === undefined) return;
    const read = await brigade.reglagesDeLaCuisine(project.nom);
    if (read === undefined || current()?.nom !== project.nom) return;
    kitchenRead = read;
    drawKitchenSettings(project);
    kitchenGroup.hidden = false;
  }

  return {
    // The project opens: each part reads its own project; the repository part has nothing to show where no file of the project can be read.
    open(/** @type {Project} */ project) {
      removal.hidden = true;
      void readRemoval(project);
      setAcronym(project);
      setColors(project);
      setMenuBar();
      kitchenStates = statesOfProjects.get(project.nom) ?? new Map();
      statesOfProjects.set(project.nom, kitchenStates);
      void readKitchenSettings(project);
      repositoryGroup.hidden = true;
      void mountTheCardProject(doc, sheet, { projet: project.nom, pont: brigade }).then(() => (repositoryGroup.hidden = sheet.hidden));
    },
    setMenuBar,
    readTheIcon,
  };
}
