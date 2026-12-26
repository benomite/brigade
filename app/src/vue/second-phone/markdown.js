// @ts-check
// A message of the second, as the phone shows it: the markdown the second writes — paragraphs, lists, code, bold, italic, links — drawn
// as elements, never as HTML: every text goes in with `textContent`, and only an `http(s)` address becomes a link. A link does not
// navigate the app's WebView: it asks `open` for the phone's browser (app/android/web/pont.js, `ouvrirLeLien`).

/** @typedef {{ createElement(balise: string): any }} Fabrique */

const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))|(https?:\/\/[^\s<>)\]]+)|(\*[^*\n]+\*|_[^_\n]+_)/g;

/** @param {Fabrique} doc @param {string} text @param {string} url @param {(url: string) => void} open */
function link(doc, text, url, open) {
  const made = doc.createElement("a");
  made.textContent = text;
  made.href = url;
  made.addEventListener("click", (/** @type {{ preventDefault?: () => void }} */ event) => {
    event.preventDefault?.();
    open(url);
  });
  return made;
}

/** @param {Fabrique} doc @param {string} text @param {(url: string) => void} open @returns {any[]} */
function inline(doc, text, open) {
  /** @type {any[]} */
  const out = [];
  let from = 0;
  for (const found of text.matchAll(INLINE)) {
    const at = found.index ?? 0;
    if (at > from) out.push(text.slice(from, at));
    const [whole] = found;
    const [, code, bold, labelled, bare] = found;
    if (code !== undefined) {
      const made = doc.createElement("code");
      made.textContent = whole.slice(1, -1);
      out.push(made);
    } else if (bold !== undefined) {
      const made = doc.createElement("strong");
      made.textContent = whole.slice(2, -2);
      out.push(made);
    } else if (labelled !== undefined) {
      const close = whole.lastIndexOf("](");
      out.push(link(doc, whole.slice(1, close), whole.slice(close + 2, -1), open));
    } else if (bare !== undefined) {
      // A sentence's full stop or comma after an address is not part of it.
      const url = whole.replace(/[.,;:!?]+$/, "");
      out.push(link(doc, url, url, open), whole.slice(url.length));
    } else {
      const made = doc.createElement("em");
      made.textContent = whole.slice(1, -1);
      out.push(made);
    }
    from = at + whole.length;
  }
  if (from < text.length) out.push(text.slice(from));
  return out;
}

/** @param {Fabrique} doc @param {string} text @param {(url: string) => void} open */
export function renderMarkdown(doc, text, open) {
  const root = doc.createElement("div");
  root.className = "texte-md";
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  /** @type {any} */
  let list;
  /** @type {string[]} */
  let paragraph = [];
  const endParagraph = () => {
    if (paragraph.length === 0) return;
    const made = doc.createElement("p");
    paragraph.forEach((line, index) => made.append(...(index === 0 ? [] : [doc.createElement("br")]), ...inline(doc, line, open)));
    root.append(made);
    paragraph = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = /** @type {string} */ (lines[i]);
    if (/^```/.test(line)) {
      endParagraph();
      list = undefined;
      const code = [];
      for (i++; i < lines.length && !/^```/.test(/** @type {string} */ (lines[i])); i++) code.push(lines[i]);
      const pre = doc.createElement("pre");
      pre.textContent = code.join("\n");
      root.append(pre);
      continue;
    }
    const item = /^\s*(?:[-*]|\d+[.)])\s+(.*)$/.exec(line);
    if (item !== null) {
      endParagraph();
      const ordered = /^\s*\d/.test(line);
      if (list === undefined || list.tagName?.toLowerCase() !== (ordered ? "ol" : "ul")) {
        list = doc.createElement(ordered ? "ol" : "ul");
        root.append(list);
      }
      const made = doc.createElement("li");
      made.append(...inline(doc, /** @type {string} */ (item[1]), open));
      list.append(made);
      continue;
    }
    list = undefined;
    if (line.trim() === "") {
      endParagraph();
      continue;
    }
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading !== null) {
      endParagraph();
      const made = doc.createElement("p");
      const strong = doc.createElement("strong");
      strong.textContent = /** @type {string} */ (heading[1]);
      made.append(strong);
      root.append(made);
      continue;
    }
    paragraph.push(line);
  }
  endParagraph();
  return root;
}
