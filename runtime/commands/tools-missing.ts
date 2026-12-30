import { checkThePrerequisites, type OptionsOfPrerequisites } from "../../app/src/prerequisites.ts";
import type { StateOfPrerequisite } from "../../app/src/vue/bridge.d.ts";
import type { ToolMissing } from "../../app/src/second/tool-missing.ts";

const LOGIN_COMMAND = { "github-sign-in": "gh auth login", "claude-login": "claude auth login" } as const;

function installOf(item: StateOfPrerequisite): { install: string; link: string } {
  const { action } = item;
  if (action === undefined) return { install: "", link: "" };
  if (action.kind === "install") return { install: action.label, link: action.page };
  if (action.kind === "app") return { install: `${action.label}: run \`${LOGIN_COMMAND[action.id]}\``, link: "" };
  return { install: action.words, link: "" };
}

const reasonOf = (item: StateOfPrerequisite): string =>
  ({ missing: `${item.name} is not installed on this computer`, "signed-out": `${item.name} is not logged in on this computer`, unknown: item.detail ?? `${item.name} could not be checked`, ready: "" })[item.state];

export const missingOf = (items: readonly StateOfPrerequisite[]): ToolMissing[] =>
  items.filter((item) => item.state !== "ready").map((item) => ({ tool: item.name, reason: reasonOf(item), ...installOf(item) }));

export async function toolsMissingOf(options: OptionsOfPrerequisites): Promise<ToolMissing[]> {
  return missingOf((await checkThePrerequisites(options)).items);
}

export const sentenceOfMissing = (missing: ToolMissing): string =>
  `${missing.tool}: ${missing.reason}. ${missing.install}${missing.link === "" ? "" : ` (${missing.link})`}`;
