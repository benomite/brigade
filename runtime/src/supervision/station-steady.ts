import type { KitchenOptions } from "../kitchen/index.ts";
import { station } from "./station-pause.ts";

const WHY = "the station came back from a sleep or a lost network less than 15 minutes ago";
export function stationSteady(options: KitchenOptions) {
  const { log, now = Date.now, resumed = station.resumed } = options;
  let said = false;
  const held = () => {
    const holding = resumed() > 0 && now() - resumed() < 15 * 60_000;
    if (holding && !said) log(`the supervisor waits: ${WHY}`);
    return (said = holding);
  };
  return { held, unless: <T,>(kind: string, actions: T[]): T[] => (kind === "supervisor" && held() ? (log(`the supervisor's answer is not applied: ${WHY}`), []) : actions) };
}
