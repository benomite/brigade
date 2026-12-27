import { fileURLToPath } from "node:url";
export const ROLE_OF_SECOND = fileURLToPath(new URL("./role.md", import.meta.url));

export type Hook = { matcher?: string; hooks: { type: "command"; command: string; timeout?: number }[] };
export type Hooks = Record<string, Hook[]>;
export type SettingsOfSecond = { hooks?: Hooks };

export function settingsOfSecond(...parts: readonly Hooks[]): SettingsOfSecond {
  const hooks: Hooks = {};
  for (const part of parts) for (const [event, hookFiles] of Object.entries(part)) hooks[event] = [...(hooks[event] ?? []), ...hookFiles];
  return Object.keys(hooks).length === 0 ? {} : { hooks };
}
export type SecondTurn = { role: string; settings: SettingsOfSecond };
