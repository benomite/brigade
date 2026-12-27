import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readSecrets } from "./call.ts";
import { readTools, TOOLS_DECLARATION, type Tool, proofMissing, type KitchenSettings, type ReviewRule } from "../shared/index.ts";

export type StationTools = { name: string; capabilities: ReadonlySet<string>; secrets: ReadonlySet<string> };
export type ToolCheck = { ok: true } | { ok: false; message: string };

const words = (text: string) => text.split(/[,\s]+/).filter(Boolean);
export const toolsOf = (body: string): string[] => [...new Set(words(/^Tools:[ \t]*(.+)$/im.exec(body)?.[1] ?? ""))];
export const capabilitiesOf = (env: NodeJS.ProcessEnv): Set<string> => new Set(words(env.BRIGADE_STATION_PROVIDES ?? ""));

export const secretNames = (file: string | undefined): Set<string> =>
  new Set(file === undefined || !existsSync(file) ? [] : Object.entries(readSecrets(readFileSync(file, "utf8"))).flatMap(([name, value]) => (value === "" ? [] : [name])));

export function checkTool(name: string, declared: readonly Tool[], station: StationTools): ToolCheck {
  const tool = declared.find((one) => one.name === name);
  const lacks = tool === undefined ? `is not declared by the project (\`.brigade/tools.json\`)` : tool.secret !== undefined && !station.secrets.has(tool.secret) ? `needs the secret ${tool.secret}, which station “${station.name}” does not hold`
    : tool.capability !== undefined && !station.capabilities.has(tool.capability) ? `needs the capability ${tool.capability}, which station “${station.name}” does not provide` : null;
  return lacks === null ? { ok: true } : { ok: false, message: `The tool “${name}” ${lacks}.` };
}

const covering = (reviews: readonly ReviewRule[], title: string) => reviews.filter((r) => r.paths.length === 0 || r.paths.some((path) => title.toLowerCase().includes(path.replace(/\/+$/, "").toLowerCase())));

export function toolsGate({ station, declared, comments, comment, settings }: {
  station: () => StationTools; declared: () => Promise<readonly Tool[]>; settings?: () => KitchenSettings | null;
  comments: (n: number) => Promise<string[]>; comment: (n: number, body: string, marker: string) => Promise<unknown>;
}) {
  const seen = new Map<number, string>();
  return {
    async hold<A extends { kind: string; issue?: number }>(actions: A[], issues: readonly { number: number; title?: string; tools?: string[] }[]): Promise<A[]> {
      let have: readonly Tool[] | undefined;
      const waiting = new Map<number, string>();
      for (const action of actions) {
        const issue = action.kind === "take" ? issues.find((one) => one.number === action.issue) : undefined;
        const tools = issue?.tools ?? [];
        const reviews = issue === undefined ? [] : covering(settings?.()?.reviews ?? [], issue.title ?? "");
        if (tools.length + reviews.length > 0) have ??= await declared();
        const lacks = tools.map((name) => checkTool(name, have ?? [], station())).flatMap((check) => (check.ok ? [] : [check.message]));
        const why = [...lacks, ...reviews.flatMap((r) => proofMissing(r, have ?? []))].join(" ");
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

const ASK = fileURLToPath(new URL("./ask.ts", import.meta.url));
export const toolsHelp = (names: readonly string[] | undefined): string =>
  names === undefined || names.length === 0 ? "" : `Ce ticket utilise : ${names.join(", ")}. Appelle un outil depuis ton worktree : \`node ${ASK} <outil> [argument…]\`. La cuisine l'exécute, avec son secret, et te rend sa sortie ; les fichiers qu'il écrit arrivent dans ton worktree.`;

export const declaredTools = async (git: (cwd: string, args: string[]) => Promise<string>, clone: string, base: string): Promise<Tool[]> =>
  readTools(await git(clone, ["show", `origin/${base}:${TOOLS_DECLARATION}`]).catch(() => '{"tools":[]}')).tools;
