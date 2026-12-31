import { hooksOfGestures, SCRIPT_OF_GESTURES } from "../gestures/hook-of-gestures.ts";
import { hooksOfBlockage, SCRIPT_OF_BLOCKAGE } from "./hook-of-blockage.ts";
import { hooksOfTheFile, SCRIPT_OF_THE_FILE, type Target } from "./hook-of-the-file.ts";
import { hooksOfParking, SCRIPT_OF_PARKING } from "./hook-of-parking.ts";
import { settingsOfSecond, type Hooks } from "./launch.ts";

export const SCRIPTS_OF_THE_HOOKS: readonly string[] = [SCRIPT_OF_THE_FILE, SCRIPT_OF_BLOCKAGE, SCRIPT_OF_PARKING, SCRIPT_OF_GESTURES];

export function hooksOfSecond(options: { node: string; gh: string; cible: Target; station?: true }): Hooks {
  const { node, gh, cible } = options;
  return settingsOfSecond(hooksOfTheFile({ node, gh, cible }), hooksOfBlockage({ node, cible, ...(options.station === undefined ? {} : { station: true as const }) }), hooksOfParking({ node, cible }), hooksOfGestures({ node, cible })).hooks ?? {};
}
