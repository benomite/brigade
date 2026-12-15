// A setting the kitchen applies to a project, changed from its Settings: `.brigade/kitchen.json` (risk, release, design, screens) or
// the network allowlist `.claude/brigade/reseau`, on the project's base branch. Never written in place: the new file is proposed by a
// pull request towards that branch (`proposeTheFile`, caps-duration.ts), one setting at a time. What the kitchen would refuse is
// refused here, naming why, before any request is written. This module composes the requests; what carries them is given.
import { proposeTheFile, type PrOpen } from "./caps-duration.ts";
import { readSettings } from "../../runtime/src/shared/design/review-file.ts";
import { NETWORK_DECLARATION, ruleOf } from "../../runtime/src/shared/network-declaration.ts";
import { SETTINGS_FILE } from "../../runtime/src/shared/kitchen-settings-of-project.ts";
import { githubHost } from "./code-host/github.ts";
import { refusalOf, type AnswerGitHub } from "./account/board/client.ts";
import type { CodeHost } from "./code-host/host.ts";
import { PROPOSES } from "./box.ts";
import type { ClientOfThePriority } from "./priority.ts";

export type SettingChange = { key: "design" | "release"; value: string } | { key: "risk" | "screens" | "reseau"; value: string[] };
export type RenderedOfSetting = ({ propose: string; key: string } & PrOpen) | { refus: string; detail?: string };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

function changeOf(received: unknown): SettingChange {
  const { key, value } = isObject(received) ? received : {};
  if (key === "design" || key === "release") {
    if (value !== "auto" && value !== "chef") throw new Error(`"${key}" must be "auto" or "chef"`);
    return { key, value };
  }
  if (key === "risk" || key === "screens" || key === "reseau") {
    if (!Array.isArray(value) || !value.every((one) => typeof one === "string")) throw new Error(`"${key}" must be a list of ${key === "reseau" ? "hosts" : "paths"}`);
    const items = value.map((one: string) => one.trim());
    if (items.some((one) => one === "")) throw new Error(`"${key}" has an empty entry`);
    if (key === "reseau") for (const item of items) { const rule = ruleOf(item.toLowerCase()); if (typeof rule === "string") throw new Error(`“${item}” opens nothing: ${rule}`); }
    return { key, value: [...new Set(key === "reseau" ? items.map((one) => one.toLowerCase()) : items)] };
  }
  throw new Error("the change names no setting of the kitchen");
}

async function readTheFile(client: ClientOfThePriority, repository: string, branch: string | null, path: string, host: CodeHost<AnswerGitHub> = githubHost(repository, client.lire)): Promise<{ text: string; sha: string } | null> {
  const readOne = await host.file(path, branch);
  if (readOne.status === 404) return null;
  if (readOne.status !== 200) throw refusalOf(`the reading of ${path}`, readOne);
  const { content, sha } = isObject(readOne.data) ? readOne.data : {};
  if (typeof content !== "string" || typeof sha !== "string") throw new Error(`GitHub gave ${path} without its content`);
  return { text: Buffer.from(content, "base64").toString("utf8"), sha };
}

// The network file with its hosts replaced by `hosts`: its comments stay, above the hosts.
const networkText = (text: string, hosts: string[]) => `${[...text.split("\n").filter((line) => line.trim().startsWith("#")), ...hosts].join("\n").replace(/^\n+/, "").replace(/\n+$/, "")}\n`;

// Proposes one setting changed, as the screen sends it: the file read again, that one key replaced (the other keys stay as they are),
// the result judged as the kitchen reads it, then a pull request opened towards the base branch. Throws, with what went wrong.
export async function proposeTheSetting(client: ClientOfThePriority, repository: string, branch: string | null, received: unknown, host?: CodeHost<AnswerGitHub>): Promise<PrOpen & { key: string }> {
  const change = changeOf(received);
  const path = change.key === "reseau" ? NETWORK_DECLARATION : SETTINGS_FILE;
  const file = await readTheFile(client, repository, branch, path, host);
  let text: string;
  if (change.key === "reseau") {
    text = networkText(file?.text ?? "", change.value);
  } else {
    let object: Record<string, unknown> = {};
    if (file !== null) {
      try {
        const parsed: unknown = JSON.parse(file.text);
        if (!isObject(parsed)) throw new Error(`${SETTINGS_FILE} is not a JSON object`);
        object = parsed;
      } catch (error) {
        throw new Error(`${SETTINGS_FILE} cannot be changed until it is fixed: ${message(error)}`);
      }
    }
    if (JSON.stringify(object[change.key]) === JSON.stringify(change.value)) throw new Error(`${change.key} already says so`);
    text = `${JSON.stringify({ ...object, [change.key]: change.value }, null, 2)}\n`;
    const judged = readSettings(text);
    if ("unreadable" in judged) throw new Error(judged.unreadable);
  }
  if (file !== null && text === file.text) throw new Error(`${change.key} already says so`);
  const openOne = await proposeTheFile(client, repository, branch, { chemin: path, texte: text, sha: file?.sha ?? null, dit: `set ${change.key === "reseau" ? "the network allowlist" : change.key}`, ou: "Settings > kitchen settings", ...(host === undefined ? {} : { hote: host }) });
  return { key: change.key, ...openOne };
}

export async function changeTheSetting<P>({ nom: name, projet: project, depotDe: repositoryOf, brancheDe: branchOf, client, changement: change, hoteDe: hostOf }: { nom: unknown; projet: P | undefined; depotDe: (project: P) => Promise<string>; brancheDe: (project: P) => string | null; client: ClientOfThePriority; changement: unknown; hoteDe?: (project: P, repository: string) => CodeHost<AnswerGitHub> | undefined }): Promise<RenderedOfSetting> {
  if (project === undefined) return { refus: `nothing was done: “${String(name)}” is no longer in the projects file` };
  try {
    const repository = await repositoryOf(project);
    return { propose: PROPOSES, ...(await proposeTheSetting(client, repository, branchOf(project), change, hostOf?.(project, repository))) };
  } catch (error) {
    return { refus: `nothing was proposed: ${message(error)}` };
  }
}
