// The welcome of the first opening (#5594): no project yet, no engine ready. Each prerequisite with its state, then every engine
// this computer offers with its gesture: any one of them ready lets the newcomer go on (#6739).
import type { Prerequisites } from "../../../app/src/vue/bridge.d.ts";
import { configuration, demarrage, type Ecran, MAINTENANT } from "./commun.ts";

const PREREQUIS: Prerequisites = {
  ready: false,
  items: [
    { id: "git", name: "Git", state: "ready" },
    { id: "gh", name: "GitHub", state: "ready", login: "chef" },
  ],
  engines: [
    { id: "claude-subscription", name: "Claude (subscription)", state: "signed-out", action: { kind: "app", id: "claude-login", label: "Log in to Claude" } },
    { id: "claude-api-key", name: "Claude (API key)", state: "not-set", action: { kind: "words", words: "Put an Anthropic API key in a file only you can read, then open Brigade with BRIGADE_ANTHROPIC_API_KEY_FILE naming that file." } },
    { id: "codex", name: "Codex", state: "missing", action: { kind: "words", words: "Install the Codex CLI (npm install -g @openai/codex)." } },
    { id: "endpoint", name: "Model endpoint", state: "not-set", action: { kind: "endpoint" } },
  ],
  engine: "claude-subscription",
};

export const ecran: Ecran = {
  dit: "The welcome of the first opening: no project yet, the prerequisites with their state, then every engine this computer offers, each with its gesture (#5594, #6739)",
  largeur: 1440,
  hauteur: 900,
  etapes: [],
  donnees: () => ({
    maintenant: MAINTENANT,
    reponses: { demarrage: demarrage(configuration([])), prerequis: PREREQUIS },
    envois: {},
  }),
};
