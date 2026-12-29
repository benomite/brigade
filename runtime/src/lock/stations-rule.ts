import { isWords, stationLabels } from "../shared/index.ts";
import { stationId } from "./station-id.ts";

export function stationRefusal(declared: unknown, root: string, unreadable: string | null = null): string | null {
  if (unreadable !== null) return `${unreadable}: the station ${JSON.stringify(stationId(root))} refuses the project until it can read its "stations" rule`;
  if (declared === undefined) return null;
  const { names, traits } = { names: [], traits: [], ...(typeof declared === "object" ? declared : null) } as Record<string, unknown>;
  const name = stationId(root);
  const own = stationLabels(process.env.BRIGADE_STATION_SETTINGS ?? "");
  if (!isWords(names) || !isWords(traits) || names.length + traits.length === 0) return `"stations" is ${JSON.stringify(declared)}: expected {"names": [words], "traits": [words]}, one word at least; the station ${JSON.stringify(name)} refuses the project`;
  if (names.includes(name) || (traits.length > 0 && traits.every((trait) => own.includes(trait)))) return null;
  return `"stations" ${JSON.stringify(declared)} lists no station but ${JSON.stringify(name)} with traits ${JSON.stringify(own)}`;
}
