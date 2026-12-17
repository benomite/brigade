// The tools a ticket needs, and whether this station can run them: a tool whose secret or capability the station lacks is never run, and
// the ticket is not taken here (another station may have it). What is missing is said once on the ticket. A secret is only checked by
// name: its value is never kept, returned or logged.
import { existsSync, readFileSync } from "node:fs";
import type { Tool } from "./shared/tools-declaration.ts";

export type StationTools = { name: string; capabilities: ReadonlySet<string>; secrets: ReadonlySet<string> };
export type ToolCheck = { ok: true } | { ok: false; message: string };

const words = (text: string) => text.split(/[,\s]+/).filter(Boolean);
// `Tools: voice, godot` in a ticket's body.
export const toolsOf = (body: string): string[] => [...new Set(words(/^Tools:[ \t]*(.+)$/im.exec(body)?.[1] ?? ""))];
export const capabilitiesOf = (env: NodeJS.ProcessEnv): Set<string> => new Set(words(env.BRIGADE_STATION_PROVIDES ?? ""));

// The names of the secrets the file holds a non-empty value for (`NAME=value` lines); the values are dropped as they are read.
export const secretNames = (file: string | undefined): Set<string> =>
  new Set(file === undefined || !existsSync(file) ? [] : readFileSync(file, "utf8").split("\n").flatMap((line) => {
    const [, name, value] = /^\s*(?:export\s+)?(\w+)\s*=\s*(.*?)\s*$/.exec(line) ?? [];
    return name !== undefined && (value ?? "").replace(/^["']|["']$/g, "") !== "" ? [name] : [];
  }));

// May this station run this tool? The message is the one the ticket and the cook both get.
export function checkTool(name: string, declared: readonly Tool[], station: StationTools): ToolCheck {
  const tool = declared.find((one) => one.name === name);
  const lacks = tool === undefined ? `is not declared by the project (\`.brigade/tools.json\`)` : tool.secret !== undefined && !station.secrets.has(tool.secret) ? `needs the secret ${tool.secret}, which station “${station.name}” does not hold`
    : tool.capability !== undefined && !station.capabilities.has(tool.capability) ? `needs the capability ${tool.capability}, which station “${station.name}” does not provide` : null;
  return lacks === null ? { ok: true } : { ok: false, message: `The tool “${name}” ${lacks}.` };
}

// Before a take: the ticket's tools this station lacks. A ticket still waiting on the next turn is told so once per station and reason
// (another station may take it in between, and then nothing is said).
export function toolsGate({ station, declared, comments, comment }: {
  station: () => StationTools; declared: () => Promise<readonly Tool[]>;
  comments: (n: number) => Promise<string[]>; comment: (n: number, body: string, marker: string) => Promise<unknown>;
}) {
  const seen = new Map<number, string>();
  return {
    async hold<A extends { kind: string; issue?: number }>(actions: A[], issues: readonly { number: number; tools?: string[] }[]): Promise<A[]> {
      let have: readonly Tool[] | undefined;
      const waiting = new Map<number, string>();
      for (const action of actions) {
        const tools = action.kind === "take" ? issues.find((one) => one.number === action.issue)?.tools ?? [] : [];
        if (tools.length > 0) have ??= await declared();
        const why = tools.map((name) => checkTool(name, have ?? [], station())).flatMap((check) => (check.ok ? [] : [check.message])).join(" ");
        if (why !== "") waiting.set(action.issue as number, why);
      }
      await tell(waiting);
      return actions.filter((action) => !(action.kind === "take" && waiting.has(action.issue as number)));
    },
  };
  async function tell(waiting: ReadonlyMap<number, string>) {
    for (const [n, why] of waiting) {
      const marker = `<!-- kitchen-tools: ${station().name}: ${why} -->`;
      if (seen.get(n) !== why) seen.set(n, why);
      else if (!(await comments(n)).some((body) => body.includes(marker))) await comment(n, `The kitchen does not take this ticket on this station: ${why}`, `\n\n${marker}`);
    }
    for (const n of [...seen.keys()]) if (!waiting.has(n)) seen.delete(n);
  }
}
