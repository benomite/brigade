// What the newcomer reads before macOS announces "App Background Activity": once, during the first launch, the app says what
// runs in the background and why. It is a notification, so nothing waits for it; the mark is written before it is shown.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export const NOTICE_TITLE = "Brigade keeps cooking in the background";
export const NOTICE_BODY = "Your kitchen keeps cooking tickets when the window is closed. macOS will say that brigade-node can run in the background: that is this kitchen, and it is expected.";

// Says the notice the first time only. Never throws: a notice that cannot be shown or marked must not stop the registration.
export function explainOnce(o: { mark: string; show: (title: string, body: string) => void }): void {
  if (existsSync(o.mark)) return;
  try {
    mkdirSync(dirname(o.mark), { recursive: true });
    writeFileSync(o.mark, "explained\n");
    o.show(NOTICE_TITLE, NOTICE_BODY);
  } catch {
    // The notice is a courtesy.
  }
}
