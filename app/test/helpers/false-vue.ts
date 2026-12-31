import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { runInThisContext } from "node:vm";
import type { Bridge } from "../../src/vue/bridge.d.ts";

const VUE = join(import.meta.dirname, "../../src/vue");

type Node = Fake | string;
type Touch = { clientX: number; clientY: number };
type Event = { touches?: Touch[]; changedTouches?: Touch[]; key?: string; clientX?: number; clientY?: number; pointerId?: number; deltaY?: number; dataTransfer?: FakeTransfer; relatedTarget?: Fake | null; target?: Fake; preventDefault(): void; stopPropagation(): void };
type Listens = (event: Event) => unknown;

export class Fake {
  readonly balise: string;
  id = "";
  className = "";
  hidden = false;
  disabled = false;
  title = "";
  ariaSelected = "";
  ariaPressed = "";
  ariaExpanded: string | null = "";
  role = "";
  ariaChecked = "";
  ariaCurrent = "";
  ariaLabel = "";
  draggable = false;
  inert = false;
  value = "";
  placeholder = "";
  readOnly = false;
  ariaInvalid = "";
  checked = false;
  type = "";
  dataset: Record<string, string> = {};
  style = new FakeStyle();
  parentElement: Fake | null = null;
  #noeuds: Node[] = [];
  #ecoutes = new Map<string, Listens[]>();
  #attributs = new Set<string>();

  constructor(balise: string) {
    this.balise = balise;
  }

  get tagName(): string {
    return this.balise.toUpperCase();
  }
  get textContent(): string {
    return this.#noeuds.map((node) => (typeof node === "string" ? node : node.textContent)).join("");
  }
  set textContent(text: string) {
    this.replaceChildren(...(text === "" ? [] : [text]));
  }
  get children(): Fake[] {
    return this.#noeuds.filter((node) => typeof node !== "string");
  }
  get childElementCount(): number {
    return this.children.length;
  }
  get firstChild(): Node | null {
    return this.#noeuds[0] ?? null;
  }
  get classList() {
    const classes = () => this.className.split(" ").filter(Boolean);
    const set = (name: string, wantedOne: boolean) => void (this.className = [...classes().filter((classe) => classe !== name), ...(wantedOne ? [name] : [])].join(" "));
    return {
      contains: (name: string) => classes().includes(name),
      add: (name: string) => set(name, true),
      toggle: (name: string, wantedOne = !classes().includes(name)) => set(name, wantedOne),
    };
  }

  #adopter(noeuds: Node[]): Node[] {
    for (const node of noeuds) {
      if (typeof node === "string") continue;
      node.remove();
      node.parentElement = this;
    }
    return noeuds;
  }
  append(...noeuds: Node[]): void {
    const adopted = this.#adopter(noeuds);
    this.#noeuds.push(...adopted);
  }
  prepend(...noeuds: Node[]): void {
    const adopted = this.#adopter(noeuds);
    this.#noeuds.unshift(...adopted);
  }
  replaceChildren(...noeuds: Node[]): void {
    for (const old of this.children) old.parentElement = null;
    this.#noeuds = [];
    this.append(...noeuds);
  }
  after(...noeuds: Node[]): void {
    const parent = this.parentElement;
    if (parent === null) return;
    const poses = parent.#adopter(noeuds);
    parent.#noeuds.splice(parent.#noeuds.indexOf(this) + 1, 0, ...poses);
  }
  remove(): void {
    const parent = this.parentElement;
    if (parent === null) return;
    parent.#noeuds = parent.#noeuds.filter((node) => node !== this);
    this.parentElement = null;
  }

  addEventListener(type: string, listens: Listens): void {
    this.#ecoutes.set(type, [...(this.#ecoutes.get(type) ?? []), listens]);
  }
  declencher(type: string, event: Partial<Event> = {}): unknown[] {
    return (this.#ecoutes.get(type) ?? []).map((listens) => listens({ preventDefault: () => {}, stopPropagation: () => {}, ...event }));
  }
  click(): void {
    if (!this.disabled) this.declencher("click");
  }
  setAttribute(_name: string, _value: string): void {}
  hasAttribute(name: string): boolean {
    return this.#attributs.has(name);
  }
  toggleAttribute(name: string, wanted = !this.#attributs.has(name)): void {
    if (wanted) this.#attributs.add(name);
    else this.#attributs.delete(name);
  }
  focalise = 0;
  tabIndex = -1;
  focus(): void {
    this.focalise++;
  }
  reset(): void {}

  boite = { left: 0, top: 0, width: 0, height: 0 };
  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return this.boite;
  }
  setPointerCapture(): void {}

  closest(selector: string): Fake | null {
    const balises = selector.split(",").map((balise) => balise.trim());
    for (let pose: Fake | null = this; pose !== null; pose = pose.parentElement) if (balises.includes(pose.balise)) return pose;
    return null;
  }

  contains(other: Fake | null): boolean {
    return other !== null && (other === this || [...this.descendants()].includes(other));
  }

  querySelectorAll(selector: string): Fake[] {
    const balises = selector.split(",").map((balise) => balise.trim());
    return [...this.descendants()].filter(({ balise }) => balises.includes(balise));
  }

  descendants(): Fake[] {
    return this.children.flatMap((child) => [child, ...child.descendants()]);
  }
  dessous(balise: string): Fake[] {
    return [...this.descendants()].filter((element) => element.balise === balise);
  }
}

export class FakeTransfer {
  readonly #donnees = new Map<string, string>();
  effectAllowed = "uninitialized";
  dropEffect = "none";
  get types(): string[] {
    return [...this.#donnees.keys()];
  }
  setData(type: string, value: string): void {
    this.#donnees.set(type, value);
  }
}

export class FakeStyle {
  readonly #proprietes = new Map<string, string>();
  setProperty(name: string, value: string): void {
    this.#proprietes.set(name, value);
  }
  removeProperty(name: string): void {
    this.#proprietes.delete(name);
  }
  getPropertyValue(name: string): string {
    return this.#proprietes.get(name) ?? "";
  }
  get color(): string {
    return this.getPropertyValue("color");
  }
}

export class FakeXterm {
  readonly options: { fontFamily?: string; fontSize?: number; theme?: Record<string, string> };
  readonly ecrits: string[] = [];
  constructor(options: FakeXterm["options"]) {
    this.options = options;
  }
  write(data: string): void {
    this.ecrits.push(data);
  }
  loadAddon(): void {}
  open(): void {}
  private saisie: ((data: string) => void) | undefined;
  onData(listens: (data: string) => void): void {
    this.saisie = listens;
  }
  taper(data: string): void {
    this.saisie?.(data);
  }
  filtre: ((key: { key: string; type: string; shiftKey: boolean; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }) => boolean) | undefined;
  attachCustomKeyEventHandler(filter: NonNullable<FakeXterm["filtre"]>): void {
    this.filtre = filter;
  }
  molette: ((wheel: { deltaY: number; deltaMode: number }) => boolean) | undefined;
  attachCustomWheelEventHandler(filter: NonNullable<FakeXterm["molette"]>): void {
    this.molette = filter;
  }
  readonly buffer = { active: { type: "normal" as "normal" | "alternate" } };
  rows = 24;
  cols = 80;
  private redimension: ((size: { cols: number; rows: number }) => void) | undefined;
  onResize(listens: (size: { cols: number; rows: number }) => void): void {
    this.redimension = listens;
  }
  redimensionner(cols: number, rows: number): void {
    this.cols = cols;
    this.rows = rows;
    this.redimension?.({ cols, rows });
  }
  reinitialisations = 0;
  reset(): void {
    this.reinitialisations++;
    this.ecrits.length = 0;
  }
  elimine = false;
  selection = "";
  hasSelection(): boolean {
    return this.selection !== "";
  }
  getSelection(): string {
    return this.selection;
  }
  focalise = 0;
  focus(): void {
    this.focalise++;
  }
  dispose(): void {
    this.elimine = true;
  }
}

export function tokensOf(css: string): Map<string, string> {
  const root = /:root\s*\{([^}]*)\}/.exec(css.replace(/\/\*[\s\S]*?\*\//g, ""))?.[1] ?? "";
  return new Map([...root.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)].map(([, name = "", value = ""]) => [name, value.trim()]));
}

type Listeners = { [G in keyof Bridge as G extends `sur${string}` ? G : never]: Bridge[G] };
type Actions = Omit<Bridge, keyof Listeners>;
export type Answers = { [G in keyof Actions]?: (...args: Parameters<NonNullable<Actions[G]>>) => Awaited<ReturnType<NonNullable<Actions[G]>>> | Promise<Awaited<ReturnType<NonNullable<Actions[G]>>>> };

export type Played = {
  element(id: string): Fake;
  poses(): Fake[];
  dire<E extends keyof Listeners>(listens: E, ...args: Parameters<Parameters<NonNullable<Listeners[E]>>[0]>): void;
  fenetre(type: string): void;
  appels: { geste: string; args: unknown[] }[];
  dernier(action: keyof Actions): unknown[];
  xterms: FakeXterm[];
  polices: string[];
};

export class FakeStorage {
  readonly valeurs = new Map<string, string>();
  getItem(key: string): string | null {
    return this.valeurs.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.valeurs.set(key, value);
  }
}

export class FakeScreen {
  matches: boolean;
  readonly requetes: string[] = [];
  readonly #ecoutes: (() => void)[] = [];
  constructor(narrow: boolean) {
    this.matches = narrow;
  }
  addEventListener(_type: string, listens: () => void): void {
    this.#ecoutes.push(listens);
  }
  changer(narrow: boolean): void {
    this.matches = narrow;
    for (const listens of this.#ecoutes) listens();
  }
}

const TIMERS_WITHOUT_HELD = [
  "const setInterval = (...args) => { const minuterie = globalThis.setInterval(...args); minuterie?.unref?.(); return minuterie; };",
  "const setTimeout = (...args) => { const minuterie = globalThis.setTimeout(...args); minuterie?.unref?.(); return minuterie; };",
].join(" ");
let playable: { texte: string; modules: string[] } | undefined;
function theVuePlayable(): { texte: string; modules: string[] } {
  if (playable !== undefined) return playable;
  const source = readFileSync(join(VUE, "vue.js"), "utf8");
  const imports = /^import \{ FitAddon \} from "@xterm\/addon-fit";\nimport \{ Terminal as Xterm \} from "@xterm\/xterm";$/m;
  const itsOwn = /^import (\{[^}]*\}) from "\.\/((?:[a-z-]+\/)*[A-Za-z-]+\.js)";$/gm;
  if (!imports.test(source) || /^import /m.test(source.replace(imports, "").replace(itsOwn, ""))) throw new Error("vue.js n'importe plus ce que la fausse vue remplace : ses deux imports de xterm, et ses propres modules");
  const modules: string[] = [];
  const body = source.replace(imports, "const { FitAddon } = globalThis.fauxXterm;\nconst { Xterm } = globalThis.fauxXterm;").replace(itsOwn, (_, names: string, module: string) => {
    modules.push(module);
    return `const ${names.replace(/\b([A-Za-z_$][\w$]*) as ([A-Za-z_$][\w$]*)\b/g, "$1: $2")} = globalThis.modulesDeLaVue[${JSON.stringify(module)}];`;
  });
  playable = { texte: `(async function () { "use strict"; ${TIMERS_WITHOUT_HELD} ${body}\n})`, modules };
  return playable;
}

export async function playTheVue(answers: Answers & Required<Pick<Answers, "demarrage">>, { stockage: storage, ecran: screen, session }: { stockage?: FakeStorage; ecran?: FakeScreen; session?: FakeStorage } = {}): Promise<Played> {
  const html = readFileSync(join(VUE, "index.html"), "utf8");
  const tokens = tokensOf(readFileSync(join(VUE, "tokens.css"), "utf8"));

  const byId = new Map<string, Fake>();
  const principal = new Fake("main");
  for (const [, balise = "", attributs = ""] of html.matchAll(/<([a-z0-9]+)\b([^>]*)>/g)) {
    const id = /\bid="([^"]+)"/.exec(attributs)?.[1];
    if (id === undefined) continue;
    const pose = new Fake(balise);
    pose.id = id;
    pose.className = /\bclass="([^"]+)"/.exec(attributs)?.[1] ?? "";
    pose.hidden = /\shidden\b/.test(attributs);
    byId.set(id, pose);
  }
  const find = (id: string): Fake | null => {
    const pose = byId.get(id);
    if (pose !== undefined) return pose;
    for (const root of [principal, ...byId.values()]) for (const element of root.descendants()) if (element.id === id) return element;
    return null;
  };

  const calls: Played["appels"] = [];
  const listeners = new Map<string, (...args: unknown[]) => void>();
  const xterms: FakeXterm[] = [];
  const fonts: string[] = [];
  const bridge = new Proxy(
    {},
    {
      get:
        (_, action: string) =>
        (...args: unknown[]) => {
          if (action.startsWith("sur")) return void listeners.set(action, args[0] as (...receivedOnes: unknown[]) => void);
          calls.push({ geste: action, args });
          const reply = (answers as Record<string, ((...receivedOnes: unknown[]) => unknown) | undefined>)[action];
          return Promise.resolve(reply?.(...args));
        },
    },
  );

  const windowListeners = new Map<string, (() => void)[]>();
  Object.assign(globalThis, {
    window: {
      brigade: bridge,
      addEventListener: (type: string, listens: () => void) => windowListeners.set(type, [...(windowListeners.get(type) ?? []), listens]),
      ...(storage === undefined ? {} : { localStorage: storage }),
      ...(session === undefined ? {} : { sessionStorage: session }),
      ...(screen === undefined ? {} : { matchMedia: (request: string) => (screen.requetes.push(request), screen) }),
    },
    document: {
      documentElement: new Fake("html"),
      fonts: { load: (police: string) => (fonts.push(police), Promise.resolve([])) },
      getElementById: find,
      querySelector: (selector: string) => (selector === "main" ? principal : null),
      createElement: (balise: string) => new Fake(balise),
      createElementNS: (_namespace: string, balise: string) => new Fake(balise),
    },
    getComputedStyle: () => ({ getPropertyValue: (name: string) => tokens.get(name) ?? "" }),
    ResizeObserver: class {
      observe(): void {}
    },
    Option: function (this: Fake, text: string, value: string) {
      const option = new Fake("option");
      option.textContent = text;
      option.value = value;
      return option;
    },
    fauxXterm: {
      FitAddon: class {
        fit(): void {}
      },
      Xterm: class extends FakeXterm {
        constructor(options: FakeXterm["options"]) {
          super(options);
          xterms.push(this);
        }
      },
    },
  });

  const { texte: text, modules } = theVuePlayable();
  const loads = await Promise.all(modules.map(async (module) => [module, await import(pathToFileURL(join(VUE, module)).href)] as const));
  Object.assign(globalThis, { modulesDeLaVue: Object.fromEntries(loads) });
  await (runInThisContext(text, { filename: join(VUE, "vue.js") }) as () => Promise<void>)();
  await repos();

  return {
    element(id) {
      const pose = id === "main" ? principal : find(id);
      if (pose === null) throw new Error(`aucun élément « ${id} » dans la page`);
      return pose;
    },
    poses: () => [...new Set([principal, ...byId.values()].flatMap((root) => [root, ...root.descendants()]))],
    dire(listens, ...args) {
      const receive = listeners.get(listens);
      if (receive === undefined) throw new Error(`la vue n'écoute pas « ${listens} »`);
      receive(...args);
    },
    appels: calls,
    fenetre: (type) => void windowListeners.get(type)?.forEach((listens) => listens()),
    dernier(action) {
      const call = calls.findLast((done) => done.geste === action);
      if (call === undefined) throw new Error(`la vue n'a pas appelé « ${action} »`);
      return call.args;
    },
    xterms,
    polices: fonts,
  };
}

export const repos = (): Promise<void> => new Promise((done) => setImmediate(done));

export async function openTab(vue: Played, title: "Rail" | "Stations" | "Agents" | "Know-how"): Promise<Fake> {
  const tab = vue.element("onglets-du-projet").children.find((candidate) => candidate.textContent === title);
  if (tab === undefined) throw new Error(`pas d'onglet « ${title} »`);
  tab.click();
  await repos();
  return tab;
}

export function cardOfTicket(vue: Played, number: number): Fake | undefined {
  const finds = () => vue.element("rail").dessous("li").find((li) => li.className === "board-card" && li.children[0]?.children[0]?.textContent === `#${number}`);
  const here = finds();
  if (here !== undefined) return here;
  vue.element("onglets-du-projet").children.find((tab) => tab.textContent === "Rail")?.click();
  return finds();
}

export async function openRead(vue: Played, title: string): Promise<Fake> {
  const click = async (or: Fake | undefined, name: string): Promise<Fake> => {
    const pose = or?.children.find((candidate) => candidate.textContent === name) ?? or?.dessous("button").find((candidate) => candidate.textContent === name);
    if (pose === undefined) throw new Error(`pas de « ${name} »`);
    pose.click();
    await repos();
    return pose;
  };
  if (title !== "Settings") throw new Error(`pas de page « ${title} » : Settings n'a plus de sous-pages (#1700)`);
  return click(vue.element("onglets-du-projet"), "Settings");
}
