// A step of the turn that never answers must not keep the turn from deciding, nor the next turns from stopping at the same call (#6231).
import { Undecided } from "./worktree-git.ts";
export function bounded<T>(run: () => Promise<T>, what: string, ms: number) {
  return new Promise<T>((done, no) => {
    const timer = setTimeout(() => no(new Undecided(`${what} did not end: left behind`)), ms);
    run().then(done, no).finally(() => clearTimeout(timer));
  });
}
