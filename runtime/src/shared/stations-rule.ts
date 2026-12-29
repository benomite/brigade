import { readJson } from "./read-json.ts";

export type StationsRule = { names: string[]; traits: string[] };
export type StationsDeclaration = StationsRule | { malformed: string };
export type StationIdentity = { name: string; traits: string[] };

const isWords = (value: unknown): value is string[] => Array.isArray(value) && value.every((one) => typeof one === "string" && one !== "");

export function readStationsRule(value: unknown): StationsDeclaration | undefined {
  if (value === undefined) return undefined;
  const malformed = (reason: string) => ({ malformed: `.brigade/kitchen.json: "stations" ${reason}: expected {"names": ["<station name>"], "traits": ["<trait>"]}` });
  if (typeof value !== "object" || value === null || Array.isArray(value)) return malformed("is not an object");
  const { names = [], traits = [] } = value as Record<string, unknown>;
  if (!isWords(names)) return malformed('has "names" that is not a list of station names');
  if (!isWords(traits)) return malformed('has "traits" that is not a list of traits');
  if (names.length === 0 && traits.length === 0) return malformed("lists no name and no trait");
  return { names, traits };
}

export function stationTraits(settingsFile: string | undefined): string[] {
  const read = settingsFile === undefined ? null : readJson<{ traits?: unknown } | null>(settingsFile, null);
  return isWords(read?.traits) ? read.traits : [];
}

export function stationRefusal(declaration: StationsDeclaration | undefined, station: StationIdentity): string | null {
  if (declaration === undefined) return null;
  if ("malformed" in declaration) return `${declaration.malformed}; the station ${JSON.stringify(station.name)} refuses the project until it is fixed`;
  const allowedByName = declaration.names.includes(station.name);
  const allowedByTraits = declaration.traits.length > 0 && declaration.traits.every((trait) => station.traits.includes(trait));
  if (allowedByName || allowedByTraits) return null;
  return `the project declares the stations that may cook it (.brigade/kitchen.json "stations": names ${JSON.stringify(declaration.names)}, traits ${JSON.stringify(declaration.traits)}: a station may cook it if its name is listed or it carries every listed trait); the station ${JSON.stringify(station.name)} has traits ${JSON.stringify(station.traits)}`;
}
