import type { Git } from "../shared/index.ts";
export const AGENTS_LIST = "agents/kitchen-agents.json";
const show = (git: Git, cwd: string, ref: string, path: string) => git(cwd, ["show", `${ref}:${path}`]).catch(() => null);
export async function agentsAt(git: Git, cwd: string, ref: string): Promise<string[]> {
  const text = await show(git, cwd, ref, AGENTS_LIST);
  const listed = text === null ? [] : (JSON.parse(text) as { agents: Array<{ name: string; prompt?: string; module?: string }> }).agents;
  return (await Promise.all(listed.map(async (agent) => ((await show(git, cwd, ref, (agent.prompt ?? agent.module) as string)) === null ? "" : agent.name)))).filter(Boolean);
}
const names = (description: string, name: string) => new RegExp(`(^|[^\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\w-])`, "i").test(description);
export async function unnamedRemovedAgents(git: Git, cwd: string, base: string, head: string, description: () => Promise<string>): Promise<string[]> {
  const after = await agentsAt(git, cwd, head);
  const gone = (await agentsAt(git, cwd, base)).filter((name) => !after.includes(name));
  return gone.length === 0 ? gone :
    description().then((text) => gone.filter((name) => !names(text, name)));
}
