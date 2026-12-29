// @ts-check

export function logoOfBrigade() {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "2 18 60 28");
  svg.setAttribute("aria-hidden", "true");
  for (const [balise, attributs] of /** @type {[string, Record<string, string>][]} */ ([
    ["rect", { x: "2.5", y: "22", width: "14", height: "20", rx: "7", opacity: ".4" }],
    ["rect", { x: "19.5", y: "22", width: "14", height: "20", rx: "7", opacity: ".7" }],
    ["path", { d: "M43.5 22h4a14 10 0 0 1 0 20h-4a7 7 0 0 1-7-7v-6a7 7 0 0 1 7-7z" }],
  ])) {
    const shape = document.createElementNS(ns, balise);
    for (const [name, value] of Object.entries(attributs)) shape.setAttribute(name, value);
    svg.append(shape);
  }
  return svg;
}
