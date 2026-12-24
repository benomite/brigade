// The lines of a failed CI log that a cook is given: its last lines, and before them every failure that the tail leaves out.
// A failure is a `✖` line (a failing test, or a rule judged once the tests have passed, as the duration guard), a `not ok`, a
// gates `FAIL`, a `##[error]` or a GUT (Godot) `[Failed]` (with the `* test_name` line above it) or an engine `ERROR:` or script error (the first one often scrolls out of the tail), with the more indented lines that follow it.
const STAMP = /^\d{4}-\d\d-\d\dT[\d:.]+Z /;
const FAILURE = /^\s*(?:✖|not ok\b|FAIL\b|##\[error\]|\[Failed\]|SCRIPT ERROR|Parse Error|ERROR:)/;
const ENGINE = /^\s*ERROR:/;
const indentOf = (line: string) => /^\s*/.exec(line.replace(STAMP, ""))?.[0].length ?? 0;
// A long line keeps its start and its end, where the guard writes the duration and the limit.
const cut = (line: string) => (line.length > 300 ? `${line.slice(0, 150)}…${line.slice(-149)}` : line);

// Only the failures of a log, each with at most `follow` of its lines.
export function failureBlocks(log: readonly string[], follow = Infinity, engine = true): string[] {
  const all = log.map(cut), found: string[] = [];
  for (let i = 0; i < all.length; i++) {
    const line = all[i] as string;
    if (!FAILURE.test(line.replace(STAMP, "")) || (!engine && ENGINE.test(line.replace(STAMP, "")))) continue;
    if (i > 0 && /^\s*\* \S/.test((all[i - 1] as string).replace(STAMP, "")) && !found.includes(all[i - 1] as string)) found.push(all[i - 1] as string);
    found.push(line);
    for (let n = 0; i + 1 < all.length && (all[i + 1] as string).replace(STAMP, "").trim() !== "" && indentOf(all[i + 1] as string) > indentOf(line); n++) if (n < follow) found.push(all[++i] as string); else i++;
  }
  return found;
}

export function failureLines(log: readonly string[], lines: number): string {
  const from = Math.max(0, log.length - lines);
  const head = log.slice(0, from), every = failureBlocks(head);
  // An engine `ERROR:` a test raises on purpose, over and over, must not crowd out the failed tests: the first one stays, the failed tests take the rest.
  const before = every.length <= 20 ? every : [...every.slice(0, 3), ...failureBlocks(head, Infinity, false).slice(-17)];
  return [...before, ...(before.length > 0 ? ["…"] : []), ...log.slice(from).map(cut)].join("\n");
}
