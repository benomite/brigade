// The tools a ticket needs, and whether this station can run them: a tool whose secret or capability the station lacks is never run, and
// the ticket is not taken here (another station may have it). What is missing is said once on the ticket. A secret is only checked by
// name: its value is never kept, returned or logged.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readSecrets } from "./tools/call.ts";
import { readTools, TOOLS_DECLARATION, type Tool } from "./shared/tools-declaration.ts";
import { proofTool, type KitchenSettings, type ReviewRule } from "./shared/design/review-file.ts";

export type StationTools = { name: string; capabilities: ReadonlySet<string>; secrets: ReadonlySet<string> };
export type ToolCheck = { ok: true } | { ok: false; message: string };

const words = (text: string) => text.split(/[,\s]+/).filter(Boolean);
// `Tools: voice, godot` in a ticket's body.
export const toolsOf = (body: string): string[] => [...new Set(words(/^Tools:[ \t]*(.+)$/im.exec(body)?.[1] ?? ""))];
export const capabilitiesOf = (env: NodeJS.ProcessEnv): Set<string> => new Set(words(env.BRIGADE_STATION_PROVIDES ?? ""));

// The names of the secrets the file holds a non-empty value for; the values are dropped as they are read.
export const secretNames = (file: string | undefined): Set<string> =>
  new Set(file === undefined || !existsSync(file) ? [] : Object.entries(readSecrets(readFileSync(file, "utf8"))).flatMap(([name, value]) => (value === "" ? [] : [name])));

// May this station run this tool? The message is the one the ticket and the cook both get.
export function checkTool(name: string, declared: readonly Tool[], station: StationTools): ToolCheck {
  const tool = declared.find((one) => one.name === name);
  const lacks = tool === undefined ? `is not declared by the project (\`.brigade/tools.json\`)` : tool.secret !== undefined && !station.secrets.has(tool.secret) ? `needs the secret ${tool.secret}, which station “${station.name}” does not hold`
    : tool.capability !== undefined && !station.capabilities.has(tool.capability) ? `needs the capability ${tool.capability}, which station “${station.name}” does not provide` : null;
  return lacks === null ? { ok: true } : { ok: false, message: `The tool “${name}” ${lacks}.` };
}

// The reviews whose proof tool the project does not declare: said in the chef's words, with what to add.
export const undeclaredProofs = (settings: KitchenSettings | null, declared: readonly Tool[]): { rule: ReviewRule; message: string }[] =>
  (settings?.reviews ?? []).flatMap((rule) => {
    const name = rule.proof === null ? null : proofTool(rule.proof);
    if (name === null || declared.some((one) => one.name === name)) return [];
    const files = rule.paths.length === 0 ? "every file" : rule.paths.join(", ");
    return [{ rule, message: `The review of ${files} (.brigade/kitchen.json) asks for the tool “${name}” to prove a change, but the project declares no such tool (.brigade/tools.json). Add “${name}” there, in a pull request: until then, a ticket that changes ${files} waits.` }];
  });
// A ticket this review covers, as far as its title says: it names one of the review's paths (any ticket, for a review of every file).
const coversTitle = (rule: ReviewRule, title: string) => rule.paths.length === 0 || rule.paths.some((path) => title.toLowerCase().includes(path.replace(/\/+$/, "").toLowerCase()));

// Before a take: the ticket's tools this station lacks. A ticket still waiting on the next turn is told so once per station and reason
// (another station may take it in between, and then nothing is said).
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
        const tools = action.kind === "take" ? issues.find((one) => one.number === action.issue)?.tools ?? [] : [];
        if (tools.length > 0) have ??= await declared();
        const issue = action.kind === "take" ? issues.find((one) => one.number === action.issue) : undefined;
        const proofs = issue === undefined || settings === undefined ? [] : undeclaredProofs(settings(), (have ??= await declared())).filter((one) => coversTitle(one.rule, issue.title ?? ""));
        const why = [...tools.map((name) => checkTool(name, have ?? [], station())).flatMap((check) => (check.ok ? [] : [check.message])), ...proofs.map((one) => one.message)].join(" ");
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

// What a cook is told about the tools of its ticket: the command that calls one, by its absolute path, so it works in a project that is not Brigade.
const ASK = fileURLToPath(new URL("./tools/ask.ts", import.meta.url));
export const toolsHelp = (names: readonly string[] | undefined): string =>
  names === undefined || names.length === 0 ? "" : `Ce ticket utilise : ${names.join(", ")}. Appelle un outil depuis ton worktree : \`node ${ASK} <outil> [argument…]\`. La cuisine l'exécute, avec son secret, et te rend sa sortie ; les fichiers qu'il écrit arrivent dans ton worktree.`;

// The tools the base declares, read on `origin/<base>` like the rest of the kitchen: the clone's local branch may lag behind.
export const declaredTools = async (git: (cwd: string, args: string[]) => Promise<string>, clone: string, base: string): Promise<Tool[]> =>
  readTools(await git(clone, ["show", `origin/${base}:${TOOLS_DECLARATION}`]).catch(() => '{"tools":[]}')).tools;
