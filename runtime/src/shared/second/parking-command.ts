import { sep } from "node:path";
import { cite1 } from "./hook-of-the-file.ts";
import { inputRead, type Input } from "./parking-words.ts";

export const USAGE = [
  "usage: parking.ts park <owner>/<repo>#<issue> --who <who it waits for> --what <what it waits for> --until <YYYY-MM-DD>",
  "       parking.ts unpark <owner>/<repo>#<issue>",
].join("\n");

export type Written = { fait: string; detail: string } | { refus: string; detail: string };

export type World = {
  park: (gitlab: boolean, repository: string, ticket: number, input: Input, today: Date) => Promise<Written> | null;
  unpark: (gitlab: boolean, repository: string, ticket: number) => Promise<Written> | null;
  today: Date;
  tell: (line: string) => void;
  retell: (line: string) => void;
};

const TARGET_GITLAB = /^([A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)+)#([1-9][0-9]*)$/;
const TARGET = /^([A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9._-]+)#([1-9][0-9]*)$/;
const OPTIONS = ["--who", "--what", "--until"];

function optionsRead(suite: readonly string[]): Map<string, string> | null {
  const readEntries = new Map<string, string>();
  for (let rank = 0; rank < suite.length; rank += 2) {
    const [option = "", value] = [suite[rank], suite[rank + 1]];
    if (!OPTIONS.includes(option) || readEntries.has(option) || value === undefined) return null;
    readEntries.set(option, value);
  }
  return readEntries;
}

export async function playParking(all: readonly string[], world: World): Promise<number> {
  const gitlab = all[0] === "--gitlab";
  const [action, target, ...suite] = gitlab ? all.slice(1) : all;
  const [, repository, number] = (gitlab ? TARGET_GITLAB : TARGET).exec(target ?? "") ?? [];
  const options = optionsRead(suite);
  const formed = repository !== undefined && options !== null && (action === "park" ? options.size === OPTIONS.length : action === "unpark" && options.size === 0);
  if (!formed) {
    world.retell(USAGE);
    return 2;
  }
  const ticket = Number(number);
  let writing: Promise<Written> | null;
  if (action === "unpark") writing = world.unpark(gitlab, repository, ticket);
  else {
    const readEntry = inputRead({ quoi: options.get("--what"), qui: options.get("--who"), relance: options.get("--until") }, world.today);
    if ("refus" in readEntry) {
      world.retell(readEntry.refus);
      return 1;
    }
    writing = world.park(gitlab, repository, ticket, readEntry, world.today);
  }
  if (writing === null) {
    world.retell(USAGE);
    return 2;
  }
  const written = await writing;
  if ("refus" in written) {
    world.retell(written.detail === "" ? written.refus : `${written.refus} — ${written.detail}`);
    return 1;
  }
  world.tell(`${written.fait} — ${written.detail}`);
  return 0;
}

export function context(repository: string, node: string, script: string, separator: string = sep, provider = "", before: readonly string[] = []): string {
  const launch = `${[node, script, ...before].map((word) => cite1(word, separator)).join(" ")}${provider === "gitlab" ? " --gitlab" : ""}`;
  const ticket = `${repository === "" ? "<owner>/<repo>" : repository}#<n>`;
  return [
    "To park a ticket — it waits for someone: who, for what, until when — or to unpark it, run exactly this command. It writes on the ticket's issue what the app's buttons write, on any project, with no box command:",
    `  ${launch} park ${ticket} --who '<who>' --what '<what>' --until <YYYY-MM-DD>`,
    `  ${launch} unpark ${ticket}`,
    "Its one line says what was written, or why nothing was; relay it word for word.",
  ].join("\n");
}
