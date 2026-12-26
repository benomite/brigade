// What the station's second takes from what it shares with the computer's: its turn (role and hooks) and its channel over the
// station's own `gh`. The rest of what it needs is re-exported here so that the shared interface names it in one block.
import { callOfGh, gistTransport, rawByFetch } from "../account/gist-transport.ts";
import { conversationChannel } from "../conversation-channel.ts";
import { MAX_TEXT_BYTES } from "../conversation.ts";
import { sleep } from "../sleep.ts";
import { hooksOfBlockage } from "./hook-of-blockage.ts";
import { hooksOfParking } from "./hook-of-parking.ts";
import { hooksOfTheFile, type Target } from "./hook-of-the-file.ts";
import { ROLE_OF_SECOND, settingsOfSecond, type SecondTurn } from "./launch.ts";

export { vueOf } from "./blockage-of-second.ts";
export type { CardOfTheVue, VueOfProject } from "./context-of-blockage.ts";
export { EVENT } from "./hook-of-the-file.ts";
export { context as contextOfParking, playParking, type Written } from "./parking-command.ts";
export { brandOfWait } from "./parking-words.ts";
export type { SecondTurn } from "./launch.ts";

export function turnOfSecond(options: { node: string; cible: Target; views: string; scripts: { file: string; parking: string } }): SecondTurn {
  const { node, cible, views, scripts } = options;
  return { role: ROLE_OF_SECOND, settings: settingsOfSecond(hooksOfTheFile({ node, gh: "gh", cible, script: scripts.file }), hooksOfBlockage({ node, cible, views }), hooksOfParking({ node, cible, script: scripts.parking })) };
}

export const fit = (text: string): string => {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length <= MAX_TEXT_BYTES) return text;
  const cut = "\n… (cut: a message holds 8 KiB)";
  return `${new TextDecoder("utf-8", { fatal: false }).decode(bytes.slice(0, MAX_TEXT_BYTES - new TextEncoder().encode(cut).length)).replace(/�+$/, "")}${cut}`;
};

export async function stationChannel(options: { gh: string; env: NodeJS.ProcessEnv; repository: string; station: string; quotaPause: () => boolean }) {
  const transport = gistTransport(callOfGh(options.gh, options.env), rawByFetch);
  const project = await transport.repositoryId(options.repository);
  if (project === null) throw new Error(`GitHub does not say the ID of ${options.repository}`);
  const channel = conversationChannel({ transport, project, where: "station", station: options.station, now: Date.now, quotaPause: options.quotaPause, random: () => Math.random().toString(36).slice(2, 10).padEnd(4, "0"), sleep });
  return { ...channel, answer: (message: string, entry: Parameters<typeof channel.answer>[1]) => channel.answer(message, { ...entry, text: fit(entry.text) }) };
}
