// Drive the app the way a user does, in the same sandbox as the captures: the real view in a headless browser, in front of
// the gallery's frozen data — no GitHub, no `claude`, no network, nothing outside the page (capture.ts refuses every request
// the view makes, and the bridge is the fake one). A screen of the gallery is the starting point; the steps follow, in order:
//   click:<accessible name>   read   calls   shot:<file.png>   random:<seed>:<count>
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { sortieDans } from "./sortie.ts";
import { ecrans, NOTICE, piloter, type Session } from "./capture.ts";

export type Element = { role: string; name: string };
export type Reading = { text: string; elements: Element[]; focus: string | null };
export type Call = { nom: string; args: unknown[]; issue: string };
// What the page shows right after one action, as the rules read it.
// `target`: the element the last action used, and whether it is still on the page.
export type Moment = { calls: number; focus: string | null; tickets: string[]; target: { name: string; connected: boolean } | null };

// The calls that only read: asking twice is harmless. Every other call of the bridge is a send.
export const READS = /^(lire|regarder|tous$|faits$|demarrage$|espace$|machines$|savoir|depots|migration$|mise|avis|gestes|check)/i;

// The rules that must always hold. Each returns what it saw wrong, empty if all is well.
export type Rule = (action: string, avant: Moment, apres: Moment, calls: Call[]) => string[];

export const RULES: Record<string, Rule> = {
  "an answer is never sent twice": (_action, _avant, _apres, calls) => {
    const seen = new Set<string>();
    const twice: string[] = [];
    for (const { nom, args } of calls) {
      if (READS.test(nom)) continue;
      const key = `${nom}(${JSON.stringify(args)})`;
      if (seen.has(key)) twice.push(key);
      seen.add(key);
    }
    return twice.map((key) => `${key} was sent twice by one action`);
  },
  "no ticket is counted twice": (_action, _avant, apres) => [...new Set(apres.tickets.filter((ticket, rang) => apres.tickets.indexOf(ticket) !== rang))].map((ticket) => `ticket ${ticket} is on the board twice`),
  "focus is never lost": (_action, _avant, apres) => (apres.focus === null && apres.target?.connected === true ? [`« ${apres.target.name} » was used and is still there, but the focus is on nothing`] : []),
};

export function broken(action: string, avant: Moment, apres: Moment, calls: Call[], rules: Record<string, Rule> = RULES): string[] {
  return Object.entries(rules).flatMap(([rule, check]) => check(action, avant, apres, calls).map((what) => `${rule}: ${what}`));
}

// A small seeded generator: the same seed plays the same actions.
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// In the page: what a user can act on, named as a screen reader names it.
const PAGE = `(() => {
  const clean = (text) => (text ?? "").replace(/\\s+/g, " ").trim();
  const name = (el) => {
    const by = el.getAttribute("aria-labelledby");
    if (by) return clean(by.split(" ").map((id) => document.getElementById(id)?.textContent).join(" "));
    return clean(el.getAttribute("aria-label")) || clean(el.labels?.[0]?.textContent) || clean(el.alt) || clean(el.textContent) || clean(el.getAttribute("title")) || clean(el.getAttribute("placeholder"));
  };
  const role = (el) => el.getAttribute("role") || ({ A: "link", BUTTON: "button", INPUT: "textbox", SELECT: "combobox", TEXTAREA: "textbox", SUMMARY: "button" })[el.tagName];
  const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden" && !el.disabled && el.getAttribute("aria-disabled") !== "true";
  const acts = () => [...document.querySelectorAll("button, a[href], summary, select, textarea, input:not([type=hidden]), [role=button], [role=tab], [role=menuitem], [role=checkbox], [role=link]")].filter(shown);
  const focused = () => { const el = document.activeElement; return el && el !== document.body ? name(el) || el.tagName.toLowerCase() : null; };
  let target = null;
  window.__drive = {
    read: () => ({ text: document.body.innerText, elements: acts().map((el) => ({ role: role(el), name: name(el) })), focus: focused() }),
    moment: () => ({ calls: window.__capture.appels.length, focus: focused(), target: target && { name: name(target), connected: target.isConnected }, tickets: [...document.querySelectorAll(".colonne li[data-ticket]")].map((li) => li.dataset.ticket) }),
    // The index of the one element with that name — or the names that could have been meant.
    find: (wanted) => { const all = acts(); const hits = all.map((el, i) => (name(el) === wanted ? i : -1)).filter((i) => i >= 0); return hits.length === 1 ? { index: hits[0] } : { hits: hits.length, names: all.map(name) }; },
    act: (index, text) => { const el = acts()[index]; if (el === undefined) return false; target = el; if (el.matches("input:not([type=checkbox]):not([type=radio]), textarea")) { el.focus(); el.value = text; el.dispatchEvent(new Event("input")); el.dispatchEvent(new Event("change")); } else if (el instanceof HTMLSelectElement) { el.selectedIndex = (el.selectedIndex + 1) % el.options.length; el.dispatchEvent(new Event("change")); } else { el.focus(); el.click(); } return name(el); },
    count: () => acts().length,
  };
})()`;

export async function read(session: Session): Promise<Reading> {
  await session.evaluer(PAGE);
  return (await session.evaluer("window.__drive.read()")) as Reading;
}

export async function click(session: Session, name: string): Promise<void> {
  await session.evaluer(PAGE);
  const found = (await session.evaluer(`window.__drive.find(${JSON.stringify(name)})`)) as { index: number } | { hits: number; names: string[] };
  if (!("index" in found)) throw new Error(`« ${name} » : ${found.hits} element(s) named so, it takes exactly one — the names on the screen: ${found.names.map((one) => `« ${one} »`).join(", ")}`);
  await session.evaluer(`window.__drive.act(${found.index}, "")`);
  await session.poser(`after clicking « ${name} »`);
}

export const calls = async (session: Session): Promise<Call[]> => (await session.evaluer("window.__capture.appels")) as Call[];

const TEXTS = ["", "a", "x".repeat(300), "<b>bold</b>", "42"];

// Random actions: `count` of them from `seed`, each judged by the rules. Rules look at what one action did, so a failing
// run says the step, the name and the seed that replay it.
export async function random(session: Session, seed: number, count: number, rules: Record<string, Rule> = RULES): Promise<{ played: string[]; broken: string[] }> {
  const next = seeded(seed);
  const played: string[] = [];
  await session.evaluer(PAGE);
  const moment = async () => (await session.evaluer("window.__drive.moment()")) as Moment;
  for (let step = 1; step <= count; step++) {
    const total = (await session.evaluer("window.__drive.count()")) as number;
    if (total === 0) break;
    const avant = await moment();
    const index = Math.floor(next() * total);
    const text = TEXTS[Math.floor(next() * TEXTS.length)] ?? "";
    const name = (await session.evaluer(`window.__drive.act(${index}, ${JSON.stringify(text)})`)) as string | false;
    const label = `step ${step}: ${name === false ? `#${index}` : `« ${name} »`}`;
    played.push(label);
    try {
      await session.poser(`after ${label}`);
    } catch (error) {
      return { played, broken: [`the view stayed standing: ${error instanceof Error ? error.message : String(error)} (seed ${seed}, ${label})`] };
    }
    await session.evaluer(PAGE);
    const apres = await moment();
    const seen = (await calls(session)).slice(avant.calls);
    const wrong = broken(label, avant, apres, seen, rules);
    if (wrong.length > 0) return { played, broken: wrong.map((what) => `${what} (seed ${seed}, ${label})`) };
  }
  return { played, broken: [] };
}

const USAGE = "usage : node scripts/capture-ecran/drive.ts <screen> <step>…\n  steps: click:<accessible name>  read  calls  shot:<file.png>  random:<seed>:<count>\n  --list: the screens";

export async function main(args: string[]): Promise<number> {
  console.log(`drive ${NOTICE}`);
  const known = await ecrans();
  if (args[0] === "--list") {
    for (const [name, { dit }] of known) console.log(`${name.padEnd(30)} ${dit}`);
    return 0;
  }
  const [name, ...steps] = args;
  const screen = name === undefined ? undefined : known.get(name);
  if (screen === undefined || steps.length === 0) {
    console.error(name !== undefined && screen === undefined ? `unknown screen: ${name}` : USAGE);
    return 2;
  }
  const bad = steps.find((step) => !/^(click:.+|read|calls|shot:.+\.png|random:\d+:\d+)$/.test(step));
  if (bad !== undefined) {
    console.error(`unknown step: ${bad}\n${USAGE}`);
    return 2;
  }
  try {
    for (const step of steps) if (step.startsWith("shot:")) sortieDans(step.slice(5));
  } catch (error) {
    console.error((error as Error).message);
    return 2;
  }
  return piloter(screen, {}, async (session) => {
    let code = 0;
    for (const step of steps) {
      const [verb = "", ...rest] = step.split(":");
      const arg = rest.join(":");
      if (verb === "click") await click(session, arg);
      else if (verb === "read") {
        const { text, elements, focus } = await read(session);
        console.log(`${text.trim()}\n\nfocus: ${focus ?? "nothing"}\n${elements.map(({ role, name: one }) => `- ${role} « ${one} »`).join("\n")}`);
      } else if (verb === "calls") for (const { nom, args: given, issue } of await calls(session)) console.log(`${nom}(${given.map((one) => JSON.stringify(one)).join(", ")}) → ${issue}`);
      else if (verb === "shot") {
        const fichier = sortieDans(arg);
        mkdirSync(dirname(fichier), { recursive: true });
        writeFileSync(fichier, await session.photographier());
        console.log(`${arg} written`);
      } else {
        const [seed = 0, count = 0] = rest.map(Number);
        const { played, broken: wrong } = await random(session, seed, count);
        console.log(`${played.length} random action(s) played, seed ${seed}`);
        for (const what of wrong) console.log(`BROKEN ${what}`);
        if (wrong.length > 0) code = 1;
      }
    }
    return code;
  });
}

if (import.meta.main) {
  main(process.argv.slice(2)).then(
    (code) => (process.exitCode = code),
    (error: unknown) => {
      console.error(`drive: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    },
  );
}
