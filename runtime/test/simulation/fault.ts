// `node --import ./test/simulation/fault.ts …` with BRIGADE_SIMULATION_FAULT=<name> loads the kitchen with that fault put back (faults.ts).
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { join, relative } from "node:path";
import { applyFault, FAULTS } from "./faults.ts";

const name = process.env.BRIGADE_SIMULATION_FAULT;
const fault = FAULTS.find((one) => one.name === name);
if (name !== undefined && name !== "" && fault === undefined) throw new Error(`no fault named ${name}; they are ${FAULTS.map((one) => one.name).join(", ")}`);
if (fault !== undefined) {
  const runtime = join(import.meta.dirname, "..", "..");
  registerHooks({
    load(url, context, next) {
      const loaded = next(url, context);
      if (!url.startsWith("file:")) return loaded;
      return { ...loaded, source: applyFault(fault, relative(runtime, fileURLToPath(url)).replaceAll("\\", "/"), String(loaded.source)) };
    },
  });
}
