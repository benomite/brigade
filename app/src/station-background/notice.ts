// What the newcomer reads before macOS announces "App Background Activity": once, during the first launch, the app says what
// runs in the background and why. It is a line in the app window, so nothing waits for it; the mark is written only once the
// line has actually been shown, so a newcomer who never saw it is told again on the next opening.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export const NOTICE_TITLE = "Brigade keeps cooking in the background";
export const NOTICE_BODY = "Your kitchen keeps cooking tickets when the window is closed. macOS will say that brigade-node can run in the background: that is this kitchen, and it is expected.";

// Says the notice the first time only. `show` resolves true once the newcomer's screen has displayed it; false, a throw or a
// rejection leave no mark. Never throws: a notice that cannot be shown must not stop the registration.
export async function explainOnce(o: { mark: string; show: (title: string, body: string) => boolean | Promise<boolean> }): Promise<void> {
  if (existsSync(o.mark)) return;
  try {
    if ((await o.show(NOTICE_TITLE, NOTICE_BODY)) !== true) return;
    mkdirSync(dirname(o.mark), { recursive: true });
    writeFileSync(o.mark, "explained\n");
  } catch {
    // The notice is a courtesy.
  }
}
