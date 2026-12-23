// The supervisor judges a kitchen that runs. In the quarter of an hour after the station comes back from a sleep or a lost
// network (station-pause.ts), what it would read is the pause (ages that jumped, reads that failed), not a defect: it is not
// launched then, and an answer that ends then is not applied, so no defect is filed and nothing is parked for the chef (#6277).
import type { KitchenOptions } from "./kitchen/kitchen.ts";
import { station } from "./station-pause.ts";

const WHY = "the station came back from a sleep or a lost network less than 15 minutes ago";
export function stationSteady(options: KitchenOptions) {
  const { log, now = Date.now, resumed = station.resumed } = options;
  let said = false; // the wait is said once
  const held = () => {
    const holding = resumed() > 0 && now() - resumed() < 15 * 60_000;
    if (holding && !said) log(`the supervisor waits: ${WHY}`);
    return (said = holding);
  };
  return { held, unless: <T,>(kind: string, actions: T[]): T[] => (kind === "supervisor" && held() ? (log(`the supervisor's answer is not applied: ${WHY}`), []) : actions) };
}
