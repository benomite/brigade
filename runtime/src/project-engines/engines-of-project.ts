import type { AllowedEngines, Engine, EngineSwitch } from "../engine/index.ts";

function allowedEngines(declared: AllowedEngines, known: readonly Engine[]): AllowedEngines {
  if (declared === undefined || "problem" in declared) return declared;
  const unknown = declared.filter((id) => !known.some((one) => one.id === id)) ?? [];
  if (unknown.length === 0) return declared;
  return { problem: `.brigade/kitchen.json: "engines" names ${unknown.map((id) => JSON.stringify(id)).join(", ")}, which ${unknown.length === 1 ? "is" : "are"} not an engine of Brigade (${known.map((one) => one.id).join(", ")})` };
}

function engineWait(sw: Pick<EngineSwitch, "choose">, allowed: AllowedEngines): string | null {
  if (allowed === undefined) return null;
  const chosen = sw.choose(allowed);
  if ("blocked" in chosen) return `no agent of the project starts: ${chosen.blocked}${Array.isArray(allowed) ? `; the project allows ${allowed.join(", ")}` : ""}`;
  if ("waitUntil" in chosen) return `no agent of the project starts until ${new Date(chosen.waitUntil).toISOString()}: every engine it allows (${(allowed as readonly string[]).join(", ")}) is out of quota`;
  return null;
}

export function enginesOfProject(sw: EngineSwitch, declared: () => AllowedEngines, known: readonly Engine[]) {
  const allowed = () => allowedEngines(declared(), known);
  return {
    allowed,
    switch: { ...sw, choose: () => sw.choose(allowed()) },
    waiting: () => engineWait(sw, allowed()),
    quotaWait: (): number | string | null => {
      const chosen = sw.choose(allowed());
      return "waitUntil" in chosen ? chosen.waitUntil : "blocked" in chosen ? engineWait(sw, allowed()) : null;
    },
  };
}
