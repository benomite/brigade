export type Comment = { start: number; end: number; text: string; line: number };

const REGEX_MAY_START = /[(,=:[!&|?{};+\-*%<>~^]/;
const KEYWORDS_BEFORE_VALUE = new Set(["return", "typeof", "case", "in", "of"]);

export function commentsOf(source: string): Comment[] {
  const found: Comment[] = [];
  const braces: ("block" | "template")[] = [];
  let at = 0;
  let last = "";
  const skipTemplate = () => {
    while (at < source.length) {
      if (source[at] === "\\") at += 2;
      else if (source[at] === "`") return void at++;
      else if (source[at] === "$" && source[at + 1] === "{") {
        braces.push("template");
        at += 2;
        last = "{";
        return;
      } else at++;
    }
  };
  while (at < source.length) {
    const char = source[at]!;
    const next = source[at + 1];
    if (char === "/" && (next === "/" || next === "*")) {
      const end = next === "/" ? (source.indexOf("\n", at) < 0 ? source.length : source.indexOf("\n", at)) : source.indexOf("*/", at + 2) + 2;
      found.push({ start: at, end, text: source.slice(at, end), line: source.slice(0, at).split("\n").length });
      at = end;
    } else if (char === "'" || char === '"') {
      at++;
      while (source[at] !== char) at += source[at] === "\\" ? 2 : 1;
      at++;
      last = "x";
    } else if (char === "`") {
      at++;
      const depth = braces.length;
      skipTemplate();
      if (braces.length === depth) last = "x";
    } else if (char === "{") {
      braces.push("block");
      at++;
      last = "{";
    } else if (char === "}") {
      at++;
      if (braces.pop() === "template") {
        skipTemplate();
        last = "{";
      } else last = "}";
    } else if (char === "/") {
      if (last === "" || REGEX_MAY_START.test(last) || last === "return" || last === "=>") {
        at++;
        let inClass = false;
        while (at < source.length) {
          if (source[at] === "\\") at += 2;
          else if (source[at] === "[") inClass = true, at++;
          else if (source[at] === "]") inClass = false, at++;
          else if (source[at] === "/" && !inClass) break;
          else at++;
        }
        at++;
        while (/[a-z]/.test(source[at] ?? "")) at++;
        last = "x";
      } else {
        at++;
        last = "/";
      }
    } else if (/\s/.test(char)) at++;
    else if (/[\w$]/.test(char)) {
      let end = at;
      while (/[\w$]/.test(source[end] ?? "")) end++;
      last = KEYWORDS_BEFORE_VALUE.has(source.slice(at, end)) ? "return" : "x";
      at = end;
    } else if (char === "=" && next === ">") {
      last = "=>";
      at += 2;
    } else {
      last = char;
      at++;
    }
  }
  return found;
}

const TAGS = new Set(["type", "typedef", "param", "returns", "return", "template", "satisfies", "callback", "property", "prop"]);

function endOfBraces(text: string, from: number): number {
  let depth = 0;
  for (let at = from; at < text.length; at++) {
    if (text[at] === "{") depth++;
    else if (text[at] === "}" && --depth === 0) return at + 1;
  }
  return -1;
}

export function proseOfJsdoc(comment: string): string {
  const body = comment.replace(/^\/\*\*/, "").replace(/\*\/$/, "").split("\n").map((line) => line.replace(/^\s*\*? ?/, "")).join("\n");
  let rest = "";
  let at = 0;
  const first = body.indexOf("@");
  rest += first < 0 ? body : body.slice(0, first);
  while (first >= 0 && at < body.length) {
    const tag = body.indexOf("@", at);
    if (tag < 0) break;
    const name = /^@(\w+)/.exec(body.slice(tag))?.[1] ?? "";
    let cursor = tag + 1 + name.length;
    if (!TAGS.has(name)) {
      rest += body.slice(tag);
      break;
    }
    while (/\s/.test(body[cursor] ?? "")) cursor++;
    if (body[cursor] === "{") cursor = endOfBraces(body, cursor);
    while (/[ \t]/.test(body[cursor] ?? "")) cursor++;
    if (["param", "property", "prop", "typedef", "template", "callback"].includes(name)) cursor += /^(\[[^\]]*\]|[\w.$<>,]+)(\s*,\s*\w+)*/.exec(body.slice(cursor))?.[0].length ?? 0;
    const next = body.indexOf("\n@", cursor);
    const between = body.slice(cursor, next < 0 ? body.length : next + 1);
    const sameTag = /\s@\w+/.exec(between);
    rest += sameTag === null ? between : between.slice(0, sameTag.index);
    at = sameTag === null ? (next < 0 ? body.length : next + 1) : cursor + sameTag.index + 1;
  }
  return rest.trim();
}
