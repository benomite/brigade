export type ToolRun = { failed: string | null; exit: number | null; output: string };

const GIVE_A_SCREEN = 'if [ "$(uname)" != Darwin ] && command -v xvfb-run >/dev/null 2>&1; then export LIBGL_ALWAYS_SOFTWARE=1; exec xvfb-run -a -s "-screen 0 1280x720x24 -nolisten tcp" "$@"; fi; exec "$@"';

export const withScreen = (command: string[]): string[] => ["sh", "-c", GIVE_A_SCREEN, "sh", ...command];
