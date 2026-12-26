// A step of the turn that never answers must not keep the turn from deciding, nor the next turns from stopping at the same call (#6231).
// Its limit counts only the station's awake time: a computer that sleeps or loses its network leaves no step behind for it (#6278).
import { Undecided } from "../shared/index.ts";
import { afterAwake } from "../supervision/index.ts";
export function bounded<T>(run: () => Promise<T>, what: string, ms: number) {
  return new Promise<T>((done, no) => {
    const timer = afterAwake(ms, () => no(new Undecided(`${what} did not end: left behind`)));
    run().then(done, no).finally(() => clearTimeout(timer));
  });
}
