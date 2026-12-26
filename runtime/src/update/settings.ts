import { readFileSync } from "node:fs";
import { join } from "node:path";

export const SETTINGS = "reglages";

export type Settings = { gel: boolean; problemes: string[] };

const YES_WORDS = ["oui", "yes", "true", "1"];
const NO_WORDS = ["non", "no", "false", "0", ""];

export function readSettings(root: string): Settings {
  const file = join(root, SETTINGS);
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { gel: false, problemes: [] };
    return { gel: true, problemes: [`réglages illisibles (${file}) : ${(error as Error).message} ; dans le doute, la version reste gelée`] };
  }
  const settings: Settings = { gel: false, problemes: [] };
  text.split("\n").forEach((raw, rank) => {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) return;
    const equalsAt = line.indexOf("=");
    const key = (equalsAt === -1 ? line : line.slice(0, equalsAt)).trim();
    const value = equalsAt === -1 ? "" : line.slice(equalsAt + 1).trim().toLowerCase();
    if (key !== "gel") return void settings.problemes.push(`ligne ${rank + 1} des réglages : « ${key.slice(0, 40)} » n'est pas un réglage connu (gel)`);
    settings.gel = !NO_WORDS.includes(value) || YES_WORDS.includes(value);
    if (!YES_WORDS.includes(value) && !NO_WORDS.includes(value)) settings.problemes.push(`ligne ${rank + 1} des réglages : gel=${value.slice(0, 40)} — attendu oui ou non ; dans le doute, la version reste gelée`);
  });
  return settings;
}
