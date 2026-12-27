import { Undecided } from "../shared/index.ts";
import { afterAwake } from "../supervision/index.ts";
export function bounded<T>(run: () => Promise<T>, what: string, ms: number) {
  return new Promise<T>((done, no) => {
    const timer = afterAwake(ms, () => no(new Undecided(`${what} did not end: left behind`)));
    run().then(done, no).finally(() => clearTimeout(timer));
  });
}
