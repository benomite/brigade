import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Target } from "./hook-of-the-file.ts";
import { contextOfBlockage, type VueOfProject } from "./context-of-blockage.ts";

export const QUESTION_OF_BLOCKAGE = /bloqu|blocked|stuck|what('| i)s (happening|going on)|qu'est-ce qui se passe|que se passe/i;

const EVENT_OF_BACKGROUND = /^\s*(<task-notification|monitor event)/i;

export const VIEWS = (): string => join(tmpdir(), "brigade-second-vue");
export const vueOf = (views: string, name: string): string => join(views, `${name.replace(/[^\w.-]/g, "_")}.json`);

function readTheVue(views: string, name: string): VueOfProject | undefined {
  try {
    const vue = JSON.parse(readFileSync(vueOf(views, name), "utf8")) as Partial<VueOfProject>;
    return Array.isArray(vue.banners) && Array.isArray(vue.rail) ? (vue as VueOfProject) : undefined;
  } catch {
    return undefined;
  }
}

export function blockage(entry: { prompt?: string }, target: Target, views: string = VIEWS()): string {
  if (!entry.prompt || !QUESTION_OF_BLOCKAGE.test(entry.prompt) || EVENT_OF_BACKGROUND.test(entry.prompt)) return "";
  const vue = readTheVue(views, target.nom);
  return vue === undefined ? "" : JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: contextOfBlockage(entry.prompt, vue) } });
}

if (import.meta.main) {
  try {
    const output = blockage(JSON.parse(readFileSync(0, "utf8")) as { prompt?: string }, { nom: process.argv[2] ?? "" }, process.argv[3] || VIEWS());
    if (output !== "") process.stdout.write(`${output}\n`);
  } catch {}
  process.exit(0);
}
