// The one place where the runtime waits for a delay: a poll of a state that sends no event sleeps here.
export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
