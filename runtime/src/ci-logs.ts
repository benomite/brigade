import type { Gestures } from "./kitchen/github.ts";

// The failing checks' last log lines, for a cook that has no token to read them.
export const ciLogsOf = (act: Pick<Gestures, "failedLogs">, mask: (raw: string) => string) => async (pr: number): Promise<string> => {
  const logs = await act.failedLogs(pr).catch((error: Error) => [{ name: "CI logs", log: `unreadable: ${error.message}` }]);
  return logs.map((one) => `\n\n#### ${one.name}\n\n\`\`\`\`\n${mask(one.log).replaceAll("````", "` ` ` `")}\n\`\`\`\``).join("");
};
