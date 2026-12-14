// What a closing issue proposes to its cook: the duplicates (`D<n>`) and dead exports (`M<n>`) the observation spots, with the files to write to remove each.
import { DOC, spotDeadCode, type Text } from "./dead-code.ts";
import { spotDuplicates } from "./duplicates.ts";
const MAX = 40; // an issue proposes no more: it stays readable, and what it may remove stays reviewable
export type Candidate = { id: string; what: string; files: string[] };
const list = (paths: string[]) => paths.map((path) => `\`${path}\``).join(", ");

export function candidates(texts: Text[]): Candidate[] {
  const docs = texts.filter(({ path }) => DOC.test(path)); // docs that write a name do not keep it alive: they go with it
  const naming = (name: string) => docs.filter(({ text }) => new RegExp(`(?<![\\w$])${name.replaceAll("$", "\\$")}(?![\\w$])`).test(text)).map(({ path }) => path);
  const duplicates = spotDuplicates(texts).map(({ lines, passages: [a, b] }, rank): Candidate => ({ id: `D${rank + 1}`, what: `${lines} identical lines of code: \`${a.path}:${a.start}-${a.end}\` = \`${b.path}:${b.start}-${b.end}\``, files: [...new Set([a.path, b.path])] }));
  const dead = spotDeadCode(texts).map(({ path, line, name, tests }, rank): Candidate => {
    const described = naming(name);
    return { id: `M${rank + 1}`, what: `export \`${name}\` of \`${path}:${line}\` — referenced ${tests.length === 0 ? "nowhere" : `only by tests (${list(tests)})`}${described.length === 0 ? "" : `, named in docs (${list(described)})`}`, files: [...new Set([path, ...tests, ...described])] };
  });
  return [...duplicates, ...dead];
}

export function propose(all: Candidate[]): { proposed: Candidate[]; left: number; files: string[] } {
  const proposed = all.slice(0, MAX);
  return { proposed, left: all.length - proposed.length, files: [...new Set(proposed.flatMap(({ files }) => files))].sort() };
}
