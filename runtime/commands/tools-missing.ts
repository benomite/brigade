import { checkThePrerequisites, type OptionsOfPrerequisites } from "../../app/src/prerequisites.ts";
import type { StateOfEngine, StateOfPrerequisite } from "../../app/src/vue/bridge.d.ts";
import type { ToolMissing } from "../../app/src/second/tool-missing.ts";

const LOGIN_COMMAND = { "github-sign-in": "gh auth login", "claude-login": "claude auth login" } as const;

type Piece = StateOfPrerequisite | StateOfEngine;
const SET_THE_ENDPOINT = "give its address and model in the station's settings";

function installOf(item: Piece): { install: string; link: string } {
  const { action } = item;
  if (action === undefined) return { install: "", link: "" };
  if (action.kind === "endpoint") return { install: SET_THE_ENDPOINT, link: "" };
  if (action.kind === "install") return { install: action.label, link: action.page };
  if (action.kind === "app") return { install: `${action.label}: run \`${LOGIN_COMMAND[action.id]}\``, link: "" };
  return { install: action.words, link: "" };
}

const reasonOf = (item: Piece): string =>
  ({ missing: `${item.name} is not installed on this computer`, "signed-out": `${item.name} is not logged in on this computer`, "not-set": `${item.name} is not set up on this computer`, unknown: ("detail" in item ? item.detail : undefined) ?? `${item.name} could not be checked`, ready: "" })[item.state];

const missingOf = (items: readonly Piece[]): ToolMissing[] =>
  items.filter((item) => item.state !== "ready").map((item) => ({ tool: item.name, reason: reasonOf(item), ...installOf(item) }));

export async function toolsMissingOf(options: OptionsOfPrerequisites): Promise<ToolMissing[]> {
  const read = await checkThePrerequisites(options);
  return missingOf([...read.items, ...read.engines.filter((one) => one.id === read.engine)]);
}

export const sentenceOfMissing = (missing: ToolMissing): string =>
  `${missing.tool}: ${missing.reason}. ${missing.install}${missing.link === "" ? "" : ` (${missing.link})`}`;
