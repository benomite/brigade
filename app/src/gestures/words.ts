// The words of a gesture command (gestures.ts): the positional ones and the options, read the same way by the command that runs them and
// by the card second's guard that judges them (second/card/guard.ts) — a word that one reads as a target is never read otherwise by the other.
export type Words = { positional: string[]; options: Map<string, string[]>; flags: Set<string> };
// The options that take a value (a repeatable one keeps each value), and the ones that stand alone.
const VALUED = new Set(["--body", "--title", "--label", "--add", "--remove", "--search", "--head", "--base"]);
const FLAGS = new Set(["--all"]);
export const NUMBER = /^[1-9][0-9]*$/;

// `null`: an option the command does not know, or one without its value.
export function wordsOf(args: readonly string[]): Words | null {
  const words: Words = { positional: [], options: new Map(), flags: new Set() };
  for (let i = 0; i < args.length; i++) {
    const word = args[i] ?? "";
    if (FLAGS.has(word)) words.flags.add(word);
    else if (VALUED.has(word)) {
      const value = args[++i];
      if (value === undefined) return null;
      words.options.set(word, [...(words.options.get(word) ?? []), value]);
    } else if (word.startsWith("--")) return null;
    else words.positional.push(word);
  }
  return words;
}
