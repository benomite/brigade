// @ts-check
import { displace, linesOfWheel, pressedPapers } from "./terminal-keys.js";

/** @typedef {import("../../terminals.ts").Terminal} Terminal */
/** @typedef {import("@xterm/xterm").Terminal} Xterm */
/** @typedef {import("@xterm/addon-fit").FitAddon} FitAddon */
/** @typedef {{ terminal: Terminal, xterm: Xterm, ajuste: FitAddon, cadre: HTMLDivElement }} ViewOfTerminal */

/**
 * @param {{ document: Document, brigade: import("../bridge.d.ts").Bridge, thread: HTMLElement, workstation: () => { mac: boolean }, Xterm: typeof import("@xterm/xterm").Terminal, FitAddon: typeof import("@xterm/addon-fit").FitAddon }} env
 */
export function holdTheTerminalViews({ document, brigade, thread, workstation, Xterm, FitAddon }) {
  /** @type {Map<number, ViewOfTerminal>} */
  const views = new Map();
  /** @type {Set<number>} */
  const closed = new Set();
  /** @param {string} name */
  const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  /** @param {number} id */
  function vue(id) {
    let heldOne = views.get(id);
    if (heldOne === undefined) {
      const xterm = new Xterm({ fontFamily: token("--police-mono"), fontSize: 13, theme: { background: token("--surface-terminal"), foreground: token("--text-terminal"), cursor: token("--text") } });
      const adjusts = new FitAddon();
      const frame = Object.assign(document.createElement("div"), { hidden: true });
      thread.append(frame);
      xterm.loadAddon(adjusts);
      xterm.open(frame);
      xterm.onData((data) => brigade.ecrire(id, data));
      xterm.attachCustomKeyEventHandler((key) => {
        const gesture = pressedPapers(key, { mac: workstation().mac, selection: xterm.hasSelection() });
        if (gesture === "copier" && key.type === "keydown" && xterm.hasSelection()) void navigator.clipboard?.writeText(xterm.getSelection());
        if (gesture !== undefined) return false;
        const displacement = displace(key);
        if (displacement !== undefined) {
          if (key.type === "keydown") brigade.ecrire(id, displacement);
          return false;
        }
        if (key.key !== "Enter" || !key.shiftKey) return true;
        if (key.type === "keydown") brigade.ecrire(id, vue(id).terminal.genre === "second" ? "\x1b\r" : "\x16\n");
        return false;
      });
      let notches = 0;
      xterm.attachCustomWheelEventHandler((wheel) => {
        if (vue(id).terminal.scrollsSession !== true || xterm.buffer.active.type !== "alternate") return true;
        notches -= linesOfWheel(wheel, { cellHeight: frame.clientHeight / xterm.rows || 16, rows: xterm.rows });
        const lines = Math.trunc(notches);
        notches -= lines;
        if (lines !== 0) brigade.scroll(id, lines);
        return false;
      });
      xterm.onResize(({ cols, rows }) => brigade.redimensionner(id, cols, rows));
      /** @type {Terminal} */
      const terminal = { id, projet: "", genre: "shell", titre: "", note: "", arrete: false };
      heldOne = { terminal, xterm, ajuste: adjusts, cadre: frame };
      views.set(id, heldOne);
    }
    return heldOne;
  }
  /** @param {number} id */
  function forget(id) {
    const closedOne = views.get(id);
    closedOne?.xterm.dispose();
    closedOne?.cadre.remove();
    views.delete(id);
    closed.add(id);
  }
  return { views, vue, forget, token, isClosed: (/** @type {number} */ id) => closed.has(id) };
}
