// @ts-check
import { button } from "../components/button/button.js";
import { created } from "../components/element/element.js";
import { RETRY } from "../lexicon/lexicon.js";

/** @typedef {import("../../stations/stations.ts").StationVue} Station */
/** @typedef {import("../../stations/stations.ts").SeenOfStations} SeenOfStations */
/** @typedef {import("../bridge.d.ts").Bridge} Bridge */
/** @typedef {import("../bridge.d.ts").FailureOfTerminal} Failure */
/** @typedef {import("../bridge.d.ts").FrameToStation} FrameToStation */
/** @typedef {{ station: string, addresses: string[] }} Attempt */
/** @typedef {{ kind: "connecting", station: string } | { kind: "open", station: string } | { kind: "no-terminal" } | { kind: "unreachable", tried: Attempt[] } | { kind: "credential-refused", station: string } | { kind: "wrong-fingerprint", station: string } | { kind: "project-not-served", station: string } | { kind: "ended", station: string, code?: number }} State */
/** @typedef {{ project: string, state: State, station: Station | undefined, connection: number | undefined, attempt: number, xterm: import("@xterm/xterm").Terminal, adjusts: import("@xterm/addon-fit").FitAddon, frame: HTMLElement }} Session */

export const KEY_OF_STATION = "phone-second-station";
export const REOPEN = "Reopen the second";

/**
 * @param {Station} station
 * @returns {Attempt}
 */
const attemptOn = ({ nom: station, terminal }) => ({ station, addresses: terminal?.addresses ?? [] });

/** @param {string[]} words */
const listed = (words) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

/**
 * @param {SeenOfStations | undefined} seen
 * @param {string} project
 * @returns {Station[]}
 */
export const stationsOfTheSecond = (seen, project) => (seen?.stations ?? []).filter(({ terminal, projets: projects }) => terminal !== undefined && projects.includes(project));

/**
 * @param {Station[]} stations
 * @param {string | undefined} lastId
 */
export const startingWithTheLast = (stations, lastId) => [...stations.filter(({ id }) => id === lastId), ...stations.filter(({ id }) => id !== lastId)];

/**
 * @param {State} state
 * @param {string} project
 */
export function sentenceOf(state, project) {
  switch (state.kind) {
    case "open":
      return "";
    case "connecting":
      return `Connecting to ${state.station}…`;
    case "no-terminal":
      return `No station of ${project} publishes a terminal yet: update the station to its latest version.`;
    case "unreachable":
      return state.tried.length === 1
        ? `This phone cannot reach ${state.tried[0]?.station}: no answer from ${listed(state.tried[0]?.addresses ?? [])}.`
        : `This phone cannot reach any of ${listed(state.tried.map(({ station }) => station))}: no answer from ${state.tried.map(({ station, addresses }) => `${station} at ${listed(addresses)}`).join("; ")}.`;
    case "credential-refused":
      return `${state.station} refused this phone's credential.`;
    case "wrong-fingerprint":
      return `${state.station} does not show the fingerprint its gist published, so this phone did not connect.`;
    case "project-not-served":
      return `${state.station} no longer serves ${project}.`;
    case "ended":
      return state.code === undefined ? `The connection to ${state.station} closed: the second ended.` : `The second ended on ${state.station} (exit code ${state.code}).`;
  }
}

/**
 * @param {Failure} failure
 * @param {Station} station
 * @returns {State}
 */
const stateOfFailure = (failure, station) => (failure === "unreachable" ? { kind: "unreachable", tried: [attemptOn(station)] } : { kind: failure, station: station.nom });

/**
 * @param {{ document: Document, brigade: Bridge, section: HTMLElement, Xterm: typeof import("@xterm/xterm").Terminal, FitAddon: typeof import("@xterm/addon-fit").FitAddon, token: (name: string) => string, storage: Pick<Storage, "getItem" | "setItem"> | undefined, stationsSeen: () => SeenOfStations | undefined }} env
 */
export function holdThePhoneSecond({ document, brigade, section, Xterm, FitAddon, token, storage, stationsSeen }) {
  /** @type {Session | undefined} */
  let session;
  let attempts = 0;
  /** @param {string} project */
  const lastStation = (project) => {
    try {
      return storage?.getItem(`${KEY_OF_STATION}/${project}`) ?? undefined;
    } catch {
      return undefined;
    }
  };
  /**
   * @param {string} project
   * @param {string} id
   */
  const remember = (project, id) => {
    try {
      storage?.setItem(`${KEY_OF_STATION}/${project}`, id);
    } catch {
      return;
    }
  };
  /** @param {Session} mine */
  const candidatesOf = (mine) => stationsOfTheSecond(stationsSeen(), mine.project);
  /** @param {Session} mine */
  function closeConnection(mine) {
    if (mine.connection !== undefined) brigade.fermerLeTerminal?.(mine.connection);
    mine.connection = undefined;
  }
  /**
   * @param {Session} mine
   * @param {FrameToStation} frame
   */
  function send(mine, frame) {
    if (mine.connection !== undefined && mine.state.kind === "open") brigade.envoyerAuTerminal?.(mine.connection, frame);
  }
  /** @param {Session} mine */
  function render(mine) {
    if (session !== mine) return;
    const { state, station } = mine;
    const candidates = candidatesOf(mine);
    const sentence = sentenceOf(state, mine.project);
    const others = candidates.filter(({ id }) => state.kind === "unreachable" || id !== station?.id);
    const seated = state.kind === "connecting" || state.kind === "open" || state.kind === "ended";
    const again = state.kind === "ended" ? REOPEN : state.kind === "unreachable" ? RETRY : undefined;
    const gestures = [
      ...(again === undefined ? [] : [button(document, again, () => reopen(mine), { sorte: "recommande" })]),
      ...(candidates.length < 2 ? [] : others.map((other) => button(document, `Switch to ${other.nom}`, () => switchTo(mine, other), { sorte: "secondaire" }))),
    ];
    const row = created(document, "div", undefined, "second-du-telephone-gestes");
    row.append(...gestures);
    section.replaceChildren(
      ...(seated && station !== undefined ? [created(document, "p", `On ${station.nom}`, "second-du-telephone-station")] : []),
      ...(sentence === "" ? [] : [created(document, "p", sentence, "second-du-telephone-phrase")]),
      ...(gestures.length === 0 ? [] : [row]),
      mine.frame,
    );
    mine.frame.hidden = state.kind !== "open" && state.kind !== "ended";
    if (state.kind === "open") mine.adjusts.fit();
  }
  /**
   * @param {Session} mine
   * @param {Station[]} order
   */
  async function connect(mine, order) {
    const attempt = ++attempts;
    mine.attempt = attempt;
    mine.xterm.reset();
    /** @type {Attempt[]} */
    const tried = [];
    for (const station of order) {
      mine.station = station;
      mine.state = { kind: "connecting", station: station.nom };
      render(mine);
      const { addresses, port, fingerprint } = /** @type {NonNullable<Station["terminal"]>} */ (station.terminal);
      const answer = (await brigade.joindreLeTerminal?.({ addresses, port, fingerprint, project: mine.project })?.catch(() => undefined)) ?? { echec: /** @type {Failure} */ ("unreachable") };
      if (session !== mine || mine.attempt !== attempt) {
        if ("connexion" in answer) brigade.fermerLeTerminal?.(answer.connexion);
        return;
      }
      if ("connexion" in answer) {
        mine.connection = answer.connexion;
        mine.state = { kind: "open", station: station.nom };
        remember(mine.project, station.id);
        render(mine);
        send(mine, { type: "resize", cols: mine.xterm.cols, rows: mine.xterm.rows });
        mine.xterm.focus();
        return;
      }
      if (answer.echec !== "unreachable") {
        mine.state = stateOfFailure(answer.echec, station);
        return render(mine);
      }
      tried.push(attemptOn(station));
    }
    mine.state = { kind: "unreachable", tried };
    render(mine);
  }
  /** @param {Session} mine */
  function reopen(mine) {
    closeConnection(mine);
    void connect(mine, startingWithTheLast(candidatesOf(mine), mine.station?.id));
  }
  /**
   * @param {Session} mine
   * @param {Station} station
   */
  function switchTo(mine, station) {
    closeConnection(mine);
    void connect(mine, [station]);
  }
  /** @param {string} project */
  function start(project) {
    const xterm = new Xterm({ fontFamily: token("--police-mono"), fontSize: 13, theme: { background: token("--surface-terminal"), foreground: token("--text-terminal"), cursor: token("--text") } });
    const adjusts = new FitAddon();
    const frame = Object.assign(document.createElement("div"), { hidden: true, className: "second-du-telephone-terminal" });
    xterm.loadAddon(adjusts);
    /** @type {Session} */
    const mine = { project, state: { kind: "no-terminal" }, station: undefined, connection: undefined, attempt: 0, xterm, adjusts, frame };
    session = mine;
    xterm.onData((data) => send(mine, { type: "input", data }));
    xterm.onResize(({ cols, rows }) => send(mine, { type: "resize", cols, rows }));
    new ResizeObserver(() => {
      if (!frame.hidden) adjusts.fit();
    }).observe(frame);
    render(mine);
    xterm.open(frame);
    const candidates = startingWithTheLast(candidatesOf(mine), lastStation(project));
    if (candidates.length > 0) void connect(mine, candidates);
  }
  brigade.surTrameDuTerminal?.((connection, frame) => {
    if (session === undefined || session.connection !== connection) return;
    const mine = session;
    if (frame.type === "output") return mine.xterm.write(frame.data);
    brigade.fermerLeTerminal?.(connection);
    mine.connection = undefined;
    mine.state = { kind: "ended", station: /** @type {Station} */ (mine.station).nom, code: frame.code };
    render(mine);
  });
  brigade.surFinDuTerminal?.((connection, failure) => {
    if (session === undefined || session.connection !== connection) return;
    const mine = session;
    mine.connection = undefined;
    const station = /** @type {Station} */ (mine.station);
    mine.state = failure === undefined ? { kind: "ended", station: station.nom } : stateOfFailure(failure, station);
    render(mine);
  });
  /** @param {string} project */
  function enter(project) {
    if (session?.project !== project) {
      leave();
      return start(project);
    }
    if (session.state.kind === "no-terminal" && candidatesOf(session).length > 0) void connect(session, startingWithTheLast(candidatesOf(session), lastStation(project)));
    else render(session);
  }
  function leave() {
    if (session === undefined) return;
    closeConnection(session);
    session.xterm.dispose();
    session = undefined;
    section.replaceChildren();
  }
  return { enter, leave, refresh: () => session !== undefined && enter(session.project) };
}
