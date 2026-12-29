import type { KitchenSettings, RefusalCode } from "../shared/index.ts";
import { stationId } from "../lock/index.ts";
import { isWords, stationLabels } from "./station-labels.ts";

export type StationVeto = { code: RefusalCode; text: string };
type Watched = { settings(): KitchenSettings | null; unreadable(): string | null };
const vetoed = (text: string): StationVeto => ({ code: "station-not-allowed", text });

function stationVeto(watched: Watched, root: string): StationVeto | null {
  let id = "";
  try { id = stationId(root); } catch {}
  const declared = watched.settings()?.stations;
  if (watched.unreadable() !== null) return vetoed(`${watched.unreadable()}: the station ${JSON.stringify(id)} refuses the project until it can read its "stations" rule`);
  if (declared === undefined) return null;
  const { names = [], traits = [] } = (declared ?? {}) as Record<string, unknown>;
  const own = stationLabels(process.env.BRIGADE_STATION_SETTINGS ?? "");
  if (!isWords(names) || !isWords(traits) || names.length + traits.length === 0) return vetoed(`"stations" is ${JSON.stringify(declared)}: expected {"names": [words], "traits": [words]}, one word at least; the station ${JSON.stringify(id)} refuses the project`);
  if (names.includes(id) || (traits.length > 0 && traits.every((trait) => own.includes(trait)))) return null;
  return vetoed(`"stations" ${JSON.stringify(declared)} lists no station but ${JSON.stringify(id)} with traits ${JSON.stringify(own)}`);
}

export function stationRule(watched: Watched, root: string) {
  const veto = () => stationVeto(watched, root);
  const guard = <A extends unknown[], R>(run: (...args: A) => R) => (...args: A): R => {
    const vetoed = veto();
    if (vetoed !== null) throw new Error(`no agent launched: ${vetoed.text}`);
    return run(...args);
  };
  return { veto, guard };
}
