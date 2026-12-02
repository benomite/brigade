// Loaded before the kitchen (`node --import`) by git-time-limit.test.ts (#5208): the timer of a git's local time limit fires
// when a SIGUSR2 comes, sent by the fake git that never ends, not after a real delay that a slow machine's git could reach too.
// The kitchen runs its gits one after the other, so the one held when the signal comes is the git that sent it.
const limit = Number(process.env.BRIGADE_GIT_LIMIT_SECONDS) * 1000;
const real = { set: globalThis.setTimeout, clear: globalThis.clearTimeout };
const held = new Map<unknown, () => void>();

globalThis.setTimeout = ((callback: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => {
  if (ms !== limit) return real.set(callback, ms, ...args);
  const timer = real.set(() => (held.delete(timer), callback(...args)), ms);
  held.set(timer, () => (real.clear(timer), held.delete(timer), callback(...args)));
  return timer;
}) as typeof setTimeout;
globalThis.clearTimeout = ((timer: Parameters<typeof clearTimeout>[0]) => (held.delete(timer), real.clear(timer))) as typeof clearTimeout;
process.on("SIGUSR2", () => { for (const fire of [...held.values()]) fire(); });
