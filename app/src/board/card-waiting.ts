// What a parked card waits for (#5580): a ticket parked for someone other than the chef (`parked`, the old `waiting`) reads
// as waiting first — who it waits for, for what, and the follow-up date — from the kitchen's last word that parked it:
// `Parked for the supervisor: <reason>`, `Parked for the supervisor by its cook: <question>`, or an agent's
// `The kitchen's supervisor: Parked: for <who>: <reason>`. Its priority is no longer its fact: it only says where it goes when it comes back.
import { isTrusted, type Comment } from "./parked-chef-github.ts";

export type Waiting = { who?: string; what?: string; followUp?: string };

const PARKED = /^(?:The kitchen's [\w-]+: )?Parked(?: for (?!the chef\b)(.+?))?(?: by its cook)?: ([\s\S]*)$/;
// A date said as the follow-up: `until 2026-12-12`, `follow up on 2026-12-12`, `follow-up: 2026-12-12`, `check again on …`.
const FOLLOW_UP = /\b(?:until|follow[- ]?up(?: on| date)?|check again(?: on)?|revisit(?: on)?|relance(?: le)?)\s*:?\s*(\d{4}-\d{2}-\d{2})\b/i;
const plain = (text: string): string => {
  const one = text.replace(/[*_`~]+/g, "").replace(/\s+/g, " ").trim();
  return one.length > 160 ? `${one.slice(0, 159).trimEnd()}…` : one;
};

// The last trusted comment that parked the ticket for someone other than the chef, read; `{}` without one.
export function waitingOf(comments: readonly Comment[]): Waiting {
  const found = [...comments].reverse().flatMap((one) => (isTrusted(one) ? [PARKED.exec((one.body as string).trim())] : [])).find((match) => match !== null);
  if (found === undefined || found === null) return {};
  // An agent's reason may name who first: `Parked: for the cook of brigade: <what>` (agents/kitchen/supervisor.md).
  const [, named, said = ""] = found;
  const lead = named === undefined ? /^for ([^:\n]{1,80}): ([\s\S]*)$/.exec(said.trim()) : null;
  const [who, reason] = lead === null ? [named, said] : [lead[1], lead[2] as string];
  // The date is said once, on its own line: the clause that gives it leaves the reason.
  const date = FOLLOW_UP.exec(reason);
  const followUp = date?.[1];
  const what = plain(date === null ? reason : `${reason.slice(0, date.index).replace(/[\s;,.—-]+$/, "")}${reason.slice(date.index + date[0].length)}`);
  return { ...(who === undefined ? {} : { who: plain(who) }), ...(what === "" ? {} : { what }), ...(followUp === undefined ? {} : { followUp }) };
}
