import { type KitchenSettings } from "../shared/index.ts";
import { stationId, stationLabels, isWords } from "../lock/index.ts";

export function stationRefusal(watched: { settings(): KitchenSettings | null; unreadable(): string | null }, root: string): string | null {
  const name = JSON.stringify(stationId(root)), declared = watched.settings()?.stations;
  if (watched.unreadable() !== null) return `${watched.unreadable()}: the station ${name} refuses the project until it can read its "stations" rule`;
  if (declared === undefined) return null;
  const { names = [], traits = [] } = (declared ?? {}) as Record<string, unknown>;
  const own = stationLabels(process.env.BRIGADE_STATION_SETTINGS ?? "");
  if (!isWords(names) || !isWords(traits) || names.length + traits.length === 0) return `"stations" is ${JSON.stringify(declared)}: expected {"names": [words], "traits": [words]}, one word at least; the station ${name} refuses the project`;
  if (names.includes(stationId(root)) || (traits.length > 0 && traits.every((trait) => own.includes(trait)))) return null;
  return `"stations" ${JSON.stringify(declared)} lists no station but ${name} with traits ${JSON.stringify(own)}`;
}
