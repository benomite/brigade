import type { RefusalCode } from "../shared/index.ts";

export type TurnServed = {
  lock: { check(): Promise<unknown> };
  readBase(): Promise<{ text: string; code: RefusalCode } | null>;
  kitchen: { turn(): Promise<unknown> };
};

export function projectTurn({ refusals, causes, log }: { refusals: Map<string, string>; causes: Map<string, RefusalCode>; log: (project: string) => (line: string) => void }) {
  const failures = new Map<string, { message: string; turns: number }>();
  return async (name: string, served: TurnServed): Promise<void> => {
    try {
      await served.lock.check(); const why = await served.readBase();
      if (why !== null) return void [refusals.set(name, why.text), causes.set(name, why.code)];
      refusals.delete(name); causes.delete(name);
      await served.kitchen.turn(); failures.delete(name);
    } catch (error) {
      const message = (error as Error).message, turns = (failures.get(name)?.message === message ? failures.get(name)!.turns : 0) + 1;
      log(name)(`turn failed — ${message}`); failures.set(name, { message, turns });
      if (turns >= 2) refusals.set(name, `turn failed ${turns} times in a row — ${message}`);
    }
  };
}
