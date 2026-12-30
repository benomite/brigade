// The phone's Second tab (#6672): the second runs on a station of the project, the phone shows its terminal. The module is played
// against a fake bridge (helpers/fake-terminal-bridge.ts), then the whole view on a phone.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { forTheBar } from "../../../src/bar.ts";
import { EXAMPLE } from "../../../src/config.ts";
import { PALETTE } from "../../../src/colors.ts";
import { HEADINGS } from "../../../src/tabs.ts";
import { EFFORTS, MODELS } from "../../../src/projects/projects.ts";
import type { SeenOfStations, StationVue } from "../../../src/stations/stations.ts";
import { holdThePhoneSecond, KEY_OF_STATION, REOPEN, sentenceOf, startingWithTheLast, stationsOfTheSecond } from "../../../src/vue/phone-second/phone-second.js";
import { RETRY as TRY_AGAIN } from "../../../src/vue/lexicon/lexicon.js";
import { Fake, FakeScreen, FakeStorage, FakeXterm, playTheVue, repos } from "../../helpers/false-vue.ts";
import { fakeTerminalBridge } from "../../helpers/fake-terminal-bridge.ts";

const NOW = "2026-10-13T10:04:12.000Z";
const station = (id: string, nom: string, projets: string[], terminal: StationVue["terminal"] | null = { port: 7443, addresses: [`${nom}.local`, `10.0.0.${id.length}`], fingerprint: `fp-${id}` }): StationVue => ({
  id,
  nom,
  machine: "Debian 12",
  etat: "en-ligne",
  ligne: "",
  dit: "online",
  version: "1.0.0",
  projets,
  max: null,
  ...(terminal === null ? {} : { terminal }),
});
const seenOf = (...stations: StationVue[]): SeenOfStations => ({ a: NOW, stations });

const xterms: FakeXterm[] = [];
class Xterm extends FakeXterm {
  constructor(options: FakeXterm["options"]) {
    super(options);
    xterms.push(this);
  }
}
class Fit {
  fits = 0;
  fit(): void {
    this.fits++;
  }
}

function open(seen: SeenOfStations | undefined, answerOf: Parameters<typeof fakeTerminalBridge>[0], storage = new FakeStorage()) {
  const fake = fakeTerminalBridge(answerOf);
  const section = new Fake("section");
  let stations = seen;
  const held = holdThePhoneSecond({
    document: { createElement: (tag: string) => new Fake(tag) } as never,
    brigade: fake.bridge as never,
    section: section as never,
    Xterm: Xterm as never,
    FitAddon: Fit as never,
    token: () => "",
    storage,
    stationsSeen: () => stations,
  });
  return { ...fake, held, section, storage, see: (next: SeenOfStations) => void (stations = next), xterm: () => xterms.at(-1) as FakeXterm };
}
const buttons = (section: Fake) => section.dessous("button").map(({ textContent }) => textContent);
const pressed = (section: Fake, label: string) => (section.dessous("button").find(({ textContent }) => textContent === label) ?? assert.fail(`no button ${label}`)).click();
const BOX = station("g1", "box", ["parade"]);
const NAS = station("g2", "nas", ["parade", "cantine"]);

beforeEach(() => {
  xterms.length = 0;
  Object.assign(globalThis, { ResizeObserver: class { observe(): void {} } });
});

describe("which station the tab picks", () => {
  test("only the stations that serve the project and publish a terminal", () => {
    const seen = seenOf(BOX, NAS, station("g3", "old", ["parade"], null), station("g4", "other", ["cantine"]));
    assert.deepEqual(stationsOfTheSecond(seen, "parade").map(({ nom }) => nom), ["box", "nas"]);
    assert.deepEqual(stationsOfTheSecond(undefined, "parade"), []);
  });

  test("the one where the session last opened comes first, the others keep their order", () => {
    assert.deepEqual(startingWithTheLast([BOX, NAS], "g2").map(({ id }) => id), ["g2", "g1"]);
    assert.deepEqual(startingWithTheLast([BOX, NAS], undefined).map(({ id }) => id), ["g1", "g2"]);
  });

  test("the session opens on the remembered station, and remembers the one it opened on", async () => {
    const storage = new FakeStorage();
    storage.setItem(`${KEY_OF_STATION}/parade`, "g2");
    const phone = open(seenOf(BOX, NAS), () => ({ connexion: 1 }), storage);
    phone.held.enter("parade");
    await repos();
    assert.deepEqual(phone.joined.map(({ addresses }) => addresses[0]), ["nas.local"]);
    assert.deepEqual(phone.joined[0], { addresses: NAS.terminal?.addresses, port: 7443, fingerprint: "fp-g2", project: "parade" });
    assert.equal(storage.getItem(`${KEY_OF_STATION}/parade`), "g2");
  });

  test("with no memory, the first station that answers: an unreachable one is passed over", async () => {
    const phone = open(seenOf(BOX, NAS), ({ fingerprint }) => (fingerprint === "fp-g1" ? { echec: "unreachable" } : { connexion: 4 }));
    phone.held.enter("parade");
    await repos();
    assert.equal(phone.joined.length, 2);
    assert.match(phone.section.textContent, /On nas/);
    assert.equal(phone.storage.getItem(`${KEY_OF_STATION}/parade`), "g2");
  });

  test("with several stations the tab says which one it is on and lets the chef switch; with one it offers no switch", async () => {
    const phone = open(seenOf(BOX, NAS), () => ({ connexion: 1 }));
    phone.held.enter("parade");
    await repos();
    assert.match(phone.section.textContent, /On box/);
    assert.deepEqual(buttons(phone.section), ["Switch to nas"]);
    pressed(phone.section, "Switch to nas");
    await repos();
    assert.deepEqual(phone.closed, [1]);
    assert.equal(phone.joined.at(-1)?.fingerprint, "fp-g2");
    assert.match(phone.section.textContent, /On nas/);
    assert.deepEqual(buttons(phone.section), ["Switch to box"]);
    assert.equal(phone.storage.getItem(`${KEY_OF_STATION}/parade`), "g2");
    const alone = open(seenOf(BOX), () => ({ connexion: 1 }));
    alone.held.enter("parade");
    await repos();
    assert.deepEqual(buttons(alone.section), []);
  });
});

describe("the terminal", () => {
  test("shows the station's output, sends what is typed and the terminal size", async () => {
    const phone = open(seenOf(BOX), () => ({ connexion: 7 }));
    phone.held.enter("parade");
    await repos();
    assert.deepEqual(phone.sent, [{ connection: 7, frame: { type: "resize", cols: 80, rows: 24 } }]);
    phone.station(7, { type: "output", data: "second · parade\r\n" });
    assert.deepEqual(phone.xterm().ecrits, ["second · parade\r\n"]);
    phone.xterm().taper("ls\r");
    assert.deepEqual(phone.sent.at(-1), { connection: 7, frame: { type: "input", data: "ls\r" } });
    phone.xterm().redimensionner(52, 30);
    assert.deepEqual(phone.sent.at(-1), { connection: 7, frame: { type: "resize", cols: 52, rows: 30 } });
    phone.station(99, { type: "output", data: "from another connection" });
    assert.equal(phone.xterm().ecrits.length, 1);
  });

  test("leaving the tab closes the connection, coming back opens a new one", async () => {
    const phone = open(seenOf(BOX), () => ({ connexion: phone.joined.length }));
    phone.held.enter("parade");
    await repos();
    phone.held.leave();
    assert.deepEqual(phone.closed, [1]);
    assert.equal(phone.xterm().elimine, true);
    assert.equal(phone.section.children.length, 0);
    phone.held.enter("parade");
    await repos();
    assert.equal(phone.joined.length, 2);
    assert.equal(xterms.length, 2);
    phone.station(2, { type: "output", data: "again" });
    assert.deepEqual(phone.xterm().ecrits, ["again"]);
  });
});

describe("the states, each in a sentence", () => {
  test("connecting", async () => {
    const phone = open(seenOf(BOX), () => new Promise(() => undefined));
    phone.held.enter("parade");
    await repos();
    assert.match(phone.section.textContent, /Connecting to box…/);
  });

  test("no station of the project publishes a terminal: the station must be updated", async () => {
    const phone = open(seenOf(station("g3", "old", ["parade"], null), station("g4", "other", ["cantine"])), () => ({ connexion: 1 }));
    phone.held.enter("parade");
    await repos();
    assert.equal(phone.section.textContent, "No station of parade publishes a terminal yet: update the station to its latest version.");
    assert.equal(phone.joined.length, 0);
    phone.see(seenOf(BOX));
    phone.held.refresh();
    await repos();
    assert.equal(phone.joined.length, 1, "a station that now publishes one is joined without leaving the tab");
  });

  test("no address answers: it says which station and what was tried, and offers to try again", async () => {
    const phone = open(seenOf(BOX), () => ({ echec: "unreachable" }));
    phone.held.enter("parade");
    await repos();
    assert.equal(phone.section.children[0]?.textContent, "This phone cannot reach box: no answer from box.local and 10.0.0.2.");
    assert.deepEqual(buttons(phone.section), [TRY_AGAIN]);
    pressed(phone.section, TRY_AGAIN);
    await repos();
    assert.equal(phone.joined.length, 2);
  });

  test("with several stations unreachable, every one is named with its addresses", async () => {
    const phone = open(seenOf(BOX, NAS), () => ({ echec: "unreachable" }));
    phone.held.enter("parade");
    await repos();
    assert.equal(phone.joined.length, 2);
    assert.match(phone.section.children[0]?.textContent ?? "", /^This phone cannot reach any of box and nas: no answer from box at box\.local and 10\.0\.0\.2; nas at nas\.local and 10\.0\.0\.2\.$/);
    assert.deepEqual(buttons(phone.section), [TRY_AGAIN, "Switch to box", "Switch to nas"]);
  });

  test("credential refused, wrong fingerprint, project not served: one sentence each, the chef can switch station", async () => {
    for (const [echec, sentence] of [
      ["credential-refused", "box refused this phone's credential."],
      ["wrong-fingerprint", "box does not show the fingerprint its gist published, so this phone did not connect."],
      ["project-not-served", "box no longer serves parade."],
    ] as const) {
      const phone = open(seenOf(BOX, NAS), ({ fingerprint }) => (fingerprint === "fp-g1" ? { echec } : { connexion: 3 }));
      phone.held.enter("parade");
      await repos();
      assert.equal(phone.joined.length, 1, "only an unreachable station is passed over");
      assert.equal(phone.section.textContent.includes(sentence), true, sentence);
      pressed(phone.section, "Switch to nas");
      await repos();
      assert.match(phone.section.textContent, /On nas/);
    }
  });

  test("the second ended: its exit code, and a button that reopens it", async () => {
    const phone = open(seenOf(BOX), () => ({ connexion: phone.joined.length }));
    phone.held.enter("parade");
    await repos();
    phone.station(1, { type: "exit", code: 0 });
    assert.match(phone.section.textContent, /The second ended on box \(exit code 0\)\./);
    assert.deepEqual(buttons(phone.section), [REOPEN]);
    pressed(phone.section, REOPEN);
    await repos();
    assert.equal(phone.joined.length, 2);
    assert.equal(phone.xterm().reinitialisations, 2);
    assert.deepEqual(buttons(phone.section), []);
  });

  test("the connection closing without an exit frame ends the second too; a failure after the connection says its cause", async () => {
    const phone = open(seenOf(BOX), () => ({ connexion: 1 }));
    phone.held.enter("parade");
    await repos();
    phone.stationEnds(1);
    assert.match(phone.section.textContent, /The connection to box closed: the second ended\./);
    pressed(phone.section, REOPEN);
    await repos();
    phone.stationEnds(1, "credential-refused");
    assert.match(phone.section.textContent, /box refused this phone's credential\./);
  });

  test("no sentence has an em dash", () => {
    const states: Parameters<typeof sentenceOf>[0][] = [{ kind: "connecting", station: "box" }, { kind: "no-terminal" }, { kind: "unreachable", tried: [{ station: "box", addresses: ["a"] }] }, { kind: "ended", station: "box", code: 1 }];
    for (const state of states) assert.equal(sentenceOf(state, "parade").includes("—"), false);
  });
});

describe("in the whole view, on a phone", () => {
  const startup = () => ({
    configuration: forTheBar({ chemin: "no projects file on this phone", projets: [{ nom: "parade", dossier: "/tmp/parade" }] }, () => true),
    palette: PALETTE,
    exemple: EXAMPLE,
    rubriques: HEADINGS,
    gestes: {},
    calibrage: { modeles: MODELS, efforts: EFFORTS },
    telephone: { github: { compte: "chef" } },
    stations: seenOf(BOX),
  });

  test("a project has a Second tab that opens the terminal of its station, and leaving it closes the connection", async () => {
    const fake = fakeTerminalBridge(() => ({ connexion: 5 }));
    const vue = await playTheVue({ demarrage: startup, espace: () => [], machines: () => [], ...fake.bridge } as never, { ecran: new FakeScreen(true) });
    vue.element("projets").children.find((entry) => entry.title.startsWith("parade"))?.click();
    await repos();
    const tabs = vue.element("onglets-du-projet");
    const second = tabs.children.find(({ textContent }) => textContent === "Second") ?? assert.fail("no Second tab on the phone");
    second.click();
    await repos();
    assert.equal(vue.element("second-du-telephone").hidden, false);
    assert.equal(vue.element("fil").hidden, true);
    assert.equal(fake.joined.length, 1);
    vue.dire("surTrameDuTerminal", 5, { type: "output", data: "hello" });
    assert.deepEqual(vue.xterms.at(-1)?.ecrits, ["hello"]);
    tabs.children.find(({ textContent }) => textContent === "Rail")?.click();
    await repos();
    assert.deepEqual(fake.closed, [5]);
    assert.equal(vue.element("second-du-telephone").hidden, true);
  });

  test("the computer's Second tab is unchanged: no phone section, its terminals as before", async () => {
    const vue = await playTheVue({ demarrage: () => ({ ...startup(), telephone: undefined }), espace: () => [], machines: () => [] } as never, { ecran: new FakeScreen(false) });
    vue.element("projets").children.find((entry) => entry.title.startsWith("parade"))?.click();
    await repos();
    assert.equal(vue.element("second-du-telephone").hidden, true);
    assert.equal(vue.element("tete-du-second").hidden, false);
  });
});
