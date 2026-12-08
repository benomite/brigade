// Le rail d'un projet posé dans la page : l'onglet, ce qui tient la place d'un rail non lu, et le signe hors ligne.
import assert from "node:assert/strict";
import { test } from "node:test";
import { holdTheRail } from "../../../src/vue/rail/set-the-rail.js";
import { Fake } from "../../helpers/false-vue.ts";

const document = { createElement: (tag: string) => new Fake(tag), activeElement: null };

function railOf(over: { tab?: string; held?: unknown; outside?: string; lit?: boolean } = {}) {
  const rail = new Fake("div");
  const calls: string[] = [];
  const held = new Map<string, unknown>(over.held === undefined ? [] : [["p", over.held]]);
  const outsideLines = new Map<string, string>(over.outside === undefined ? [] : [["p", over.outside]]);
  const env = {
    document, rail, tabOf: () => over.tab ?? "rail", RAIL: "rail",
    heldOnes: held, outsideLines, stale: new Map(), waitsOfRail: new Map(),
    agentsOfProject: { montrer: () => undefined, element: new Fake("div") },
    alertOfKitchen: Object.assign(new Fake("div"), { hidden: true }),
    block: (tag: string, text: string) => Object.assign(new Fake(tag), { textContent: text }),
    button: () => new Fake("button"),
    itselfLit: () => over.lit ?? true, sayOfNoRail: () => "no station cooks p", markRead: () => undefined,
    closeCard: () => undefined, openOne: () => undefined, phoneSeen: () => undefined, gestureOfKnowHow: () => false,
    setCooking: () => void calls.push("cooking"), setTabStations: () => void calls.push("stations"),
    brigade: {}, STATION_STOPPED: "stopped", AT_PHONE: "phone", freshness: () => [], signStale: () => [], readTheFacts: () => undefined, narrow: () => false, panelAFicher: () => true,
  };
  const { setTheRail } = holdTheRail(env as never);
  return { rail, calls, setTheRail };
}

test("l'onglet Stations pose la ligne d'alerte puis l'onglet, et nomme son rail « The stations »", () => {
  const { rail, calls, setTheRail } = railOf({ tab: "stations" });
  setTheRail({ nom: "p" } as never);
  assert.deepEqual(calls, ["cooking", "stations"]);
  assert.equal(rail.dataset.onglet, "stations");
  assert.equal(rail.ariaLabel, "The stations");
  assert.equal(rail.hidden, false);
});

test("sur Rail, le rail jamais lu dit que la première lecture est en cours", () => {
  const { rail, setTheRail } = railOf({ outside: undefined });
  setTheRail({ nom: "p", servi: true } as never);
  assert.equal(rail.dataset.onglet, "rail");
  assert.match(rail.children.map((c) => (c as Fake).textContent).join("|"), /first read of .* in progress/);
});

test("sur Rail, un projet qu'aucune station ne sert et dont rien n'est lu dit pourquoi", () => {
  const { rail, setTheRail } = railOf({ lit: false });
  setTheRail({ nom: "p" } as never);
  assert.deepEqual(rail.children.map((c) => (c as Fake).textContent), ["no station cooks p"]);
});

test("hors ligne et sans rien lu avant, le signe seul prend la place du rail", () => {
  const { rail, setTheRail } = railOf({ outside: "2026-11-09T09:41:00" });
  setTheRail({ nom: "p", servi: true } as never);
  const signs = rail.children.filter((c) => (c as Fake).className === "hors-ligne");
  assert.equal(signs.length, 1);
  assert.equal(rail.dataset.horsLigne, undefined);
});
