// A change that removes a running kitchen agent must name it in its PR description (the closer vanished in #4499 unsaid).
// The one list of the kitchen's agents is `agents/kitchen-agents.json`; an agent exists at a ref when it is listed there and its file is there (its prompt, or its `module` for an agent that is code, like the closer).
import type { Git } from "../shared/index.ts";
export const AGENTS_LIST = "agents/kitchen-agents.json";
const show = (git: Git, cwd: string, ref: string, path: string) => git(cwd, ["show", `${ref}:${path}`]).catch(() => null);
export async function agentsAt(git: Git, cwd: string, ref: string): Promise<string[]> {
  const text = await show(git, cwd, ref, AGENTS_LIST);
  const listed = text === null ? [] : (JSON.parse(text) as { agents: Array<{ name: string; prompt?: string; module?: string }> }).agents;
  return (await Promise.all(listed.map(async (agent) => ((await show(git, cwd, ref, (agent.prompt ?? agent.module) as string)) === null ? "" : agent.name)))).filter(Boolean);
}
const names = (description: string, name: string) => new RegExp(`(^|[^\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\w-])`, "i").test(description);
// The agents on `base` that are gone at `head` and that the description does not name.
export async function unnamedRemovedAgents(git: Git, cwd: string, base: string, head: string, description: () => Promise<string>): Promise<string[]> {
  const after = await agentsAt(git, cwd, head);
  const gone = (await agentsAt(git, cwd, base)).filter((name) => !after.includes(name));
  return gone.length === 0 ? gone : // the description is read (one call to the code host) only when an agent is gone
    description().then((text) => gone.filter((name) => !names(text, name)));
}
