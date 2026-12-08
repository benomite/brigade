// What the app reads of the runtime's sandbox detection (runtime/src/bac-a-sable/detection.ts), which it loads from the runtime folder
// it runs with: the app names this shape, never the runtime's module.
export type SandboxDetectionModule = {
  sondesDeLaMachine(claude: string): { plateforme: string; existe(path: string): boolean; versionDeClaude(): string | null };
  SEATBELT: string;
  VERSION_MINIMALE: string;
  auMoins(version: string, minimale: string): boolean;
};
