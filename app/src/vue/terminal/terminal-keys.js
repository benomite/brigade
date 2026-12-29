/**
 * @param {{ key: string; shiftKey: boolean; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }} touche
 * @returns {string | undefined} ce qui est écrit, ou rien quand la touche reste à xterm
 */
export function displace({ key, shiftKey, altKey = false, ctrlKey = false, metaKey = false }) {
  if (key === "Backspace") {
    if (metaKey) return "\x15";
    if (altKey) return "\x1b\x7f";
    return ctrlKey ? "\x17" : undefined;
  }
  const meaning = { ArrowLeft: "D", ArrowRight: "C", ArrowUp: "A", ArrowDown: "B" }[key];
  if (meaning === undefined || !(shiftKey || altKey || ctrlKey || metaKey)) return undefined;
  if (key === "ArrowLeft" || key === "ArrowRight") {
    const left = key === "ArrowLeft";
    if (metaKey) return left ? "\x01" : "\x05";
    if (altKey || ctrlKey) return left ? "\x1bb" : "\x1bf";
  }
  return `\x1b[${meaning}`;
}

/**
 * @param {{ deltaY: number; deltaMode: number }} wheel
 * @param {{ cellHeight: number; rows: number }} terminal
 * @returns {number} positif vers le bas, comme `deltaY`
 */
export function linesOfWheel({ deltaY, deltaMode }, { cellHeight, rows }) {
  if (deltaMode === 2) return deltaY * rows;
  return deltaMode === 1 ? deltaY : deltaY / cellHeight;
}

/**
 * @param {{ key: string; shiftKey: boolean; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }} touche
 * @param {{ mac: boolean; selection: boolean }} contexte
 * @returns {"copier" | "coller" | undefined} le geste, ou rien quand la touche reste à xterm
 */
export function pressedPapers({ key, shiftKey, altKey = false, ctrlKey = false, metaKey = false }, { mac, selection }) {
  if (mac || !ctrlKey || altKey || metaKey) return undefined;
  const letter = key.toLowerCase();
  if (letter === "c" && (shiftKey || selection)) return "copier";
  if (letter === "v") return "coller";
  return undefined;
}
