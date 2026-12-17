// The tools a ticket needs, and whether this station can run them: a tool whose secret or capability the station lacks is
// never run, and the ticket is not taken here (another station may have it). What is missing is said once, on the ticket.
// A secret is only ever checked for its presence: its value is never kept, returned or logged.
import { existsSync, readFileSync } from "node:fs";
import type { Tool } from "./shared/tools-declaration.ts";

// What a station has: its name, the capabilities it provides, and the NAMES of the secrets it holds a value for.
export type StationTools = { name: string; capabilities: ReadonlySet<string>; secrets: ReadonlySet<string> };
export type ToolCheck = { ok: true } | { ok: false; message: string };

// `Tools: voice, godot` in a ticket's body.
export const toolsOf = (body: string): string[] => [...new Set((/^Tools:[ \t]*(.+)$/im.exec(body)?.[1] ?? "").split(/[,\s]+/).filter(Boolean))];

// The names of the secrets the file holds a non-empty value for (`NAME=value` lines): the values are dropped as they are read.
export function secretNames(file: string | undefined): Set<string> {
  if (file === undefined || !existsSync(file)) return new Set();
  const names = readFileSync(file, "utf8").split("\n").flatMap((line) => {
    const [, name, value] = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line) ?? [];
    return name !== undefined && value !== undefined && value.replace(/^["']|["']$/g, "") !== "" ? [name] : [];
  });
  return new Set(names);
}

export const capabilitiesOf = (env: NodeJS.ProcessEnv): Set<string> => new Set((env.BRIGADE_STATION_PROVIDES ?? "").split(/[,\s]+/).filter(Boolean));

// May this station run this tool? The message is the one the ticket and the cook both get.
export function checkTool(name: string, declared: readonly Tool[], station: StationTools): ToolCheck {
  const tool = declared.find((one) => one.name === name);
  if (tool === undefined) return { ok: false, message: `The tool “${name}” is not declared by the project (\`.brigade/tools.json\`).` };
  if (tool.secret !== undefined && !station.secrets.has(tool.secret)) return { ok: false, message: `The tool “${name}” needs the secret ${tool.secret}, which station “${station.name}” does not hold.` };
  if (tool.capability !== undefined && !station.capabilities.has(tool.capability)) return { ok: false, message: `The tool “${name}” needs the capability ${tool.capability}, which station “${station.name}” does not provide.` };
  return { ok: true };
}

export const lackedBy = (names: readonly string[], declared: readonly Tool[], station: StationTools): string[] =>
  names.flatMap((name) => { const check = checkTool(name, declared, station); return check.ok ? [] : [check.message]; });

// Before a take: the ticket's tools this station lacks. A ticket that waits is told so once per station and reason, from the second
// turn it still waits (another station may take it in between and then nothing is said).
export function toolsGate({ station, declared, comments, comment, log }: {
  station: () => StationTools; declared: () => Promise<readonly Tool[]>;
  comments: (n: number) => Promise<string[]>; comment: (n: number, body: string, marker: string) => Promise<unknown>; log: (line: string) => void;
}) {
  const seen = new Map<number, string>();
  return {
    // The reason a ticket is not taken here, or null.
    async lacks(issue: { number: number; tools?: string[] }): Promise<string | null> {
      if ((issue.tools ?? []).length === 0) return null;
      return lackedBy(issue.tools as string[], await declared(), station()).join(" ") || null;
    },
    async tell(waiting: ReadonlyMap<number, string>) {
      for (const [n, why] of waiting) {
        const marker = `<!-- kitchen-tools: ${station().name}: ${why} -->`;
        if (seen.get(n) !== why) { seen.set(n, why); continue; }
        try { if (!(await comments(n)).some((body) => body.includes(marker))) await comment(n, `The kitchen does not take this ticket on this station: ${why}`, `\n\n${marker}`); } catch (error) { log(`#${n} lacks a tool, the reason could not be written on it — ${(error as Error).message}`); }
      }
      for (const n of [...seen.keys()]) if (!waiting.has(n)) seen.delete(n);
    },
  };
}
