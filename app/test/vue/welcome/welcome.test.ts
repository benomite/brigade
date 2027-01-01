// The welcome of the first opening (#5594): each prerequisite with its state, its button when missing, and the way on.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { holdWelcome } from "../../../src/vue/welcome/welcome.js";
import type { Prerequisites, ResultOfClaudeLogin } from "../../../src/vue/bridge.d.ts";
import { forTheBar } from "../../../src/bar.ts";
import { EXAMPLE } from "../../../src/config.ts";
import { PALETTE } from "../../../src/colors.ts";
import { HEADINGS } from "../../../src/tabs.ts";
import { EFFORTS, MODELS } from "../../../src/projects/projects.ts";
import { Fake, playTheVue, repos } from "../../helpers/false-vue.ts";

const doc = { createElement: (balise: string) => new Fake(balise) };
const everything = (node: Fake): Fake[] => [node, ...node.descendants()];
const buttons = (place: Fake) => everything(place).filter((node) => node.balise === "button");
const named = (place: Fake, text: string) => buttons(place).find((node) => node.textContent === text);

const TOOLS: Prerequisites["items"] = [
  { id: "git", name: "Git", state: "ready" },
  { id: "gh", name: "GitHub", state: "ready", login: "chef" },
];
const CLAUDE_READY = { id: "claude-subscription", name: "Claude (subscription)", state: "ready" } as const;
const CLAUDE_OUT = { id: "claude-subscription", name: "Claude (subscription)", state: "signed-out", action: { kind: "app", id: "claude-login", label: "Log in to Claude" } } as const;
const CODEX_MISSING = { id: "codex", name: "Codex", state: "missing", action: { kind: "words", words: "Install the Codex CLI (npm install -g @openai/codex)." } } as const;
const CODEX_READY = { id: "codex", name: "Codex", state: "ready" } as const;
const ENDPOINT_NOT_SET = { id: "endpoint", name: "Model endpoint", state: "not-set", action: { kind: "endpoint" } } as const;
const READY: Prerequisites = { ready: true, items: TOOLS, engines: [CLAUDE_READY, CODEX_MISSING], engine: "claude-subscription" };
const LOGGED_OUT: Prerequisites = { ready: false, items: TOOLS, engines: [CLAUDE_OUT, CODEX_MISSING], engine: "claude-subscription" };

describe("the welcome", () => {
  test("Claude logged out: a Log in to Claude button runs the log in, and the row turns green", async () => {
    let current = LOGGED_OUT;
    let logins = 0;
    const place = new Fake("section");
    await holdWelcome(place as never, doc, {
      pont: {
        prerequis: async () => current,
        seConnecterAClaude: async (): Promise<ResultOfClaudeLogin> => {
          logins += 1;
          current = READY;
          return { state: "logged-in" };
        },
      },
      apres: () => undefined,
    });
    assert.equal(place.hidden, false);
    assert.match(place.textContent, /Brigade cooks your tickets/);
    const row = () => everything(place).find((node) => node.dataset.prerequis === "claude-subscription")!;
    assert.equal(row().dataset.etat, "signed-out");
    assert.match(row().textContent, /Not logged in/);
    assert.equal(named(place, "Continue"), undefined);
    named(place, "Log in to Claude")!.click();
    await repos();
    assert.equal(logins, 1);
    assert.equal(row().dataset.etat, "ready");
    assert.equal(named(place, "Log in to Claude"), undefined);
  });

  test("a failed log in says why under the row, and the button stays", async () => {
    const place = new Fake("section");
    await holdWelcome(place as never, doc, {
      pont: { prerequis: async () => LOGGED_OUT, seConnecterAClaude: async () => ({ state: "failed", reason: "The Claude Code login did not finish (code 1)." }) },
      apres: () => undefined,
    });
    named(place, "Log in to Claude")!.click();
    await repos();
    assert.match(place.textContent, /did not finish \(code 1\)/);
    assert.ok(named(place, "Log in to Claude"));
  });

  test("a missing tool gets its install page and `I installed it`, which checks again", async () => {
    let checks = 0;
    const opened: string[] = [];
    const place = new Fake("section");
    await holdWelcome(place as never, doc, {
      pont: {
        prerequis: async () => {
          checks += 1;
          return { ready: false, items: [{ id: "git", name: "Git", state: "missing", action: { kind: "install", page: "https://git-scm.com/downloads", label: "get Git" } }], engines: [CLAUDE_READY], engine: "claude-subscription" };
        },
        ouvrirLaPage: async (url) => (opened.push(url), true),
      },
      apres: () => undefined,
    });
    named(place, "get Git")!.click();
    assert.deepEqual(opened, ["https://git-scm.com/downloads"]);
    named(place, "I installed it")!.click();
    await repos();
    assert.equal(checks, 2);
  });

  test("all met: it says so and Continue goes on with the station's engine, changing nothing", async () => {
    let went = 0;
    const written: unknown[] = [];
    const place = new Fake("section");
    await holdWelcome(place as never, doc, { pont: { prerequis: async () => READY, ecrireReglagesDeLaStation: async (change) => (written.push(change), { fait: "saved" }) }, apres: () => void (went += 1) });
    assert.match(place.textContent, /Everything Brigade needs is ready/);
    named(place, "Continue")!.click();
    await repos();
    assert.equal(went, 1);
    assert.equal(place.hidden, true);
    assert.deepEqual(written, []);
  });

  test("every engine this computer offers has its row, and any one ready lets the newcomer continue with it, not only one vendor's sign-in", async () => {
    let went = 0;
    const written: unknown[] = [];
    const place = new Fake("section");
    const onCodex: Prerequisites = { ready: true, items: TOOLS, engines: [CLAUDE_OUT, CODEX_READY, ENDPOINT_NOT_SET], engine: "claude-subscription" };
    await holdWelcome(place as never, doc, { pont: { prerequis: async () => onCodex, ecrireReglagesDeLaStation: async (change) => (written.push(change), { fait: "saved" }) }, apres: () => void (went += 1) });
    assert.deepEqual(everything(place).filter((node) => node.dataset.prerequis !== undefined).map((node) => [node.dataset.prerequis, node.dataset.etat]), [["git", "ready"], ["gh", "ready"], ["claude-subscription", "signed-out"], ["codex", "ready"], ["endpoint", "not-set"]]);
    assert.match(place.textContent, /any one of these/);
    assert.equal(named(place, "Continue"), undefined, "the station's engine is not ready: no plain Continue");
    named(place, "Continue with Codex")!.click();
    await repos();
    assert.deepEqual(written, [{ engine: "codex" }]);
    assert.equal(went, 1);
  });

  test("the station's engine ready, another ready too: Continue keeps it, Continue with the other switches to it", async () => {
    const written: unknown[] = [];
    const place = new Fake("section");
    await holdWelcome(place as never, doc, { pont: { prerequis: async () => ({ ...READY, engines: [CLAUDE_READY, CODEX_READY] }), ecrireReglagesDeLaStation: async (change) => (written.push(change), { fait: "saved" }) }, apres: () => undefined });
    assert.ok(named(place, "Continue"));
    named(place, "Continue with Codex")!.click();
    await repos();
    assert.deepEqual(written, [{ engine: "codex" }]);
  });

  test("an engine change the station refuses says why, and the welcome stays", async () => {
    let went = 0;
    const place = new Fake("section");
    const onCodex: Prerequisites = { ready: true, items: TOOLS, engines: [CLAUDE_OUT, CODEX_READY], engine: "claude-subscription" };
    await holdWelcome(place as never, doc, { pont: { prerequis: async () => onCodex, ecrireReglagesDeLaStation: async () => ({ refus: "nothing was changed: this computer cannot cook on that engine", detail: "engine Codex cannot supply the safeguard" }) }, apres: () => void (went += 1) });
    named(place, "Continue with Codex")!.click();
    await repos();
    assert.equal(went, 0);
    assert.equal(place.hidden, false);
    assert.match(place.textContent, /cannot cook on that engine: engine Codex cannot supply/);
  });

  test("a model endpoint not set up is set up in place: Try and save makes it the station's engine, then the welcome checks again", async () => {
    const written: unknown[] = [];
    let current: Prerequisites = { ready: false, items: TOOLS, engines: [CLAUDE_OUT, ENDPOINT_NOT_SET], engine: "claude-subscription" };
    const place = new Fake("section");
    await holdWelcome(place as never, doc, {
      pont: {
        prerequis: async () => current,
        ecrireReglagesDeLaStation: async (change) => {
          written.push(change);
          current = { ...current, ready: true, engines: [CLAUDE_OUT, { id: "endpoint", name: "Model endpoint", state: "ready" }], engine: "endpoint" };
          return { fait: "saved" };
        },
      },
      apres: () => undefined,
    });
    const fields = everything(place).filter((node) => node.balise === "input");
    assert.deepEqual(fields.map((node) => node.ariaLabel), ["address", "model", "key"]);
    fields[0]!.value = "http://127.0.0.1:11434/v1";
    fields[1]!.value = "a-local-model";
    named(place, "Try and save")!.click();
    await repos();
    assert.deepEqual(written, [{ engine: "endpoint", endpoint: { baseUrl: "http://127.0.0.1:11434/v1", model: "a-local-model" } }]);
    assert.ok(named(place, "Continue"), "the endpoint is now the station's engine, and ready");
  });
});

describe("the first opening of the app", () => {
  const startup = (projets: { nom: string; dossier: string }[]) => () => ({
    configuration: forTheBar({ chemin: "none", projets }, () => true),
    palette: PALETTE,
    exemple: EXAMPLE,
    rubriques: HEADINGS,
    gestes: {},
    calibrage: { modeles: MODELS, efforts: EFFORTS },
  });

  test("no project yet: the welcome is shown, with its log in button, and asks the prerequisites", async () => {
    const vue = await playTheVue({ demarrage: startup([]), prerequis: () => LOGGED_OUT });
    await repos();
    const place = vue.element("bienvenue");
    assert.equal(place.hidden, false);
    assert.ok(named(place, "Log in to Claude"));
    assert.equal(vue.appels.some(({ geste }) => geste === "prerequis"), true);
  });

  test("demo-offered is noted only once the newcomer goes on after the welcome, not at the start under it", async () => {
    const noted: unknown[] = [];
    const vue = await playTheVue({ demarrage: startup([]), prerequis: () => READY, noterEtape: (step: unknown) => void noted.push(step) });
    await repos();
    assert.deepEqual(noted, []);
    named(vue.element("bienvenue"), "Continue")!.click();
    await repos();
    assert.deepEqual(noted, ["demo-offered"]);
  });

  test("a project exists: no welcome", async () => {
    const vue = await playTheVue({ demarrage: startup([{ nom: "parade", dossier: "/tmp/parade" }]), prerequis: () => LOGGED_OUT });
    await repos();
    assert.equal(vue.element("bienvenue").hidden, true);
    assert.equal(vue.appels.some(({ geste }) => geste === "prerequis"), false);
  });
});
