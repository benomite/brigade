// The Second screen of the phone, played in the real view (#6407): the Second entry of a project's page on a phone opens the
// conversation with its second; the screen reads and sends through the bridge (a fake channel behind it), draws what the bridge says
// in `surSecond`, keeps a draft per project, says each state in one sentence, and opens a link in the phone's browser.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { forTheBar } from "../../src/bar.ts";
import { EXAMPLE } from "../../src/config.ts";
import { PALETTE } from "../../src/colors.ts";
import { HEADINGS } from "../../src/tabs.ts";
import { EFFORTS, MODELS } from "../../src/projects/projects.ts";
import type { MessageOfSecond, SecondOfPhone } from "../../../runtime/src/shared/second-of-phone.ts";
import { SENTENCES } from "../../src/vue/second-phone/second-phone.js";
import { Fake, FakeScreen, FakeStorage, type Played, playTheVue, repos } from "../helpers/false-vue.ts";

const PROJECTS = [
  { nom: "widgets", dossier: "", depot: "acme/widgets" },
  { nom: "gadgets", dossier: "", depot: "acme/gadgets" },
];
const message = (id: string, de: "chef" | "second", text: string, extra: Partial<MessageOfSecond> = {}): MessageOfSecond => ({ id, de, ou: de === "chef" ? "phone" : "station", at: "2026-12-26T09:00:00.000Z", texte: text, ...extra });
const state = (project: string, extra: Partial<SecondOfPhone> = {}): SecondOfPhone => ({ projet: project, lue: true, messages: [], attend: false, ...extra });
const LIMIT = { octets: 5 * 1024 * 1024, pieces: 4 };
const file = (name: string, type: string, size: number) => ({ name, type, size, arrayBuffer: async () => new TextEncoder().encode("x".repeat(Math.min(size, 16))).buffer });

// The phone on a narrow screen, signed in, with the bridge's Second gestures: `channel` is what the fake channel answers.
async function onThePhone(channel: { send?: (project: string, text: string) => SecondOfPhone | Promise<SecondOfPhone> } = {}, storage = new FakeStorage()) {
  const watched: (string | undefined)[] = [];
  const opened: string[] = [];
  const sent: [string, string][] = [];
  const carried: unknown[] = [];
  const vue = await playTheVue(
    {
      demarrage: () => ({ configuration: forTheBar({ chemin: "GitHub", projets: PROJECTS }, () => true), palette: PALETTE, exemple: EXAMPLE, rubriques: HEADINGS, gestes: {}, calibrage: { modeles: MODELS, efforts: EFFORTS }, telephone: { github: { compte: "chef" } } }),
      espace: () => [],
      regarderLeSecond: async (project) => void watched.push(project),
      envoyerAuSecond: async (project, text, pieces) => (sent.push([project, text]), carried.push(pieces), channel.send?.(project, text) ?? state(project, { messages: [message("m1", "chef", text, { etat: "waiting" })], attend: true })),
      ouvrirLeLien: async (url) => (opened.push(url), true),
    },
    { ecran: new FakeScreen(true), stockage: storage },
  );
  const enter = async (name: string) => {
    (vue.element("projets").children.find((pose) => pose.ariaLabel?.split(" — ")[0] === name) ?? assert.fail(`no case for ${name}`)).click();
    await repos();
  };
  const openSecond = async () => {
    (vue.element("onglets-du-projet").children.find((tab) => tab.textContent === "Second") ?? assert.fail("no Second entry")).click();
    await repos();
  };
  return { vue, enter, openSecond, watched, opened, sent, carried, storage };
}
const screen = (vue: Played) => vue.element("second-telephone");
const texts = (pose: Fake, className: string) => pose.descendants().filter((one) => one.className.split(" ").includes(className)).map((one) => one.textContent);
const field = (vue: Played) => screen(vue).dessous("textarea")[0] ?? assert.fail("no field");
const sendButton = (vue: Played) => screen(vue).dessous("button").find((one) => one.textContent === "Send") ?? assert.fail("no Send");

describe("the Second entry of a project's page, on the phone", () => {
  test("it opens the conversation of the project: the field and Send at the bottom, 44px targets, the terminals' column left hidden", async () => {
    const { vue, enter, openSecond, watched } = await onThePhone();
    await enter("widgets");
    assert.equal(screen(vue).hidden, true);
    await openSecond();
    assert.equal(screen(vue).hidden, false);
    assert.equal(vue.element("second").hidden, true);
    assert.deepEqual(watched, ["widgets"]);
    assert.equal(sendButton(vue).dataset.taille, "grand");
    assert.equal(field(vue).placeholder, "Ask the second of widgets…");
    assert.equal(screen(vue).textContent.includes(SENTENCES.reading), true);
  });

  test("leaving the screen stops its readings", async () => {
    const { vue, enter, openSecond, watched } = await onThePhone();
    await enter("widgets");
    await openSecond();
    (vue.element("onglets-du-projet").children.find((tab) => tab.textContent === "Rail") ?? assert.fail("no Rail")).click();
    await repos();
    assert.equal(screen(vue).hidden, true);
    assert.deepEqual(watched, ["widgets", undefined]);
  });
});

describe("the screen draws each state of the channel in one sentence", () => {
  const shown = async (second: SecondOfPhone) => {
    const phone = await onThePhone();
    await phone.enter("widgets");
    await phone.openSecond();
    phone.vue.dire("surSecond", "widgets", second);
    return phone;
  };

  test("empty: an invitation to write, nothing else", async () => {
    const { vue } = await shown(state("widgets"));
    assert.deepEqual(texts(screen(vue), "vide"), [SENTENCES.empty("widgets")]);
  });

  test("a thread: the chef's messages and the second's, oldest first, each with where it was written, markdown rendered", async () => {
    const { vue } = await shown(
      state("widgets", {
        messages: [
          message("a", "chef", "Why was #12 sent back?", { ou: "computer", etat: "answered" }),
          message("b", "second", "The field **refuses** it:\n\n- the Luhn check\n- the message above the form\n\nSee `form.ts` and https://github.com/acme/widgets/pull/9."),
          message("c", "chef", "Go", { ou: "phone", etat: "answered" }),
        ],
      }),
    );
    const bubbles = screen(vue).descendants().filter((one) => one.dataset.id !== undefined);
    assert.deepEqual(bubbles.map((one) => [one.dataset.id, one.className]), [["a", "message-chef"], ["b", "message-second"], ["c", "message-chef"]]);
    assert.match(texts(bubbles[0]!, "ou")[0] ?? "", /^computer /);
    assert.match(texts(bubbles[1]!, "ou")[0] ?? "", /^second · station /);
    assert.match(texts(bubbles[2]!, "ou")[0] ?? "", /^phone /);
    assert.deepEqual(bubbles[1]!.dessous("strong").map((one) => one.textContent), ["refuses"]);
    assert.deepEqual(bubbles[1]!.dessous("li").map((one) => one.textContent), ["the Luhn check", "the message above the form"]);
    assert.deepEqual(bubbles[1]!.dessous("code").map((one) => one.textContent), ["form.ts"]);
    assert.equal(screen(vue).dessous("script").length + screen(vue).dessous("img").length, 0);
  });

  test("waiting: said, with the rate at which the answer is looked for", async () => {
    const { vue } = await shown(state("widgets", { messages: [message("a", "chef", "Please", { etat: "waiting" })], attend: true }));
    assert.deepEqual(texts(screen(vue), "attente"), [SENTENCES.answering]);
    assert.match(SENTENCES.answering, /every 15 seconds/);
  });

  test("no station of the project is running: said with its consequence", async () => {
    const { vue } = await shown(state("widgets", { messages: [message("a", "chef", "Please", { etat: "waiting" })], attend: true, sansStation: true }));
    assert.deepEqual(texts(screen(vue), "sans-station"), ["No station of this project is running, so no answer will come until one runs."]);
  });

  test("a failed answer: its reason, and Try again sends the message again", async () => {
    const { vue, sent } = await shown(state("widgets", { messages: [message("a", "chef", "Do it", { etat: "failed", raison: "claude exited with code 1" })] }));
    assert.deepEqual(texts(screen(vue), "erreur-fil"), ["The second could not answer: claude exited with code 1Try again"]);
    const retry = screen(vue).dessous("button").find((one) => one.textContent === "Try again") ?? assert.fail("no Try again");
    assert.equal(retry.dataset.taille, "grand");
    retry.click();
    await repos();
    assert.deepEqual(sent, [["widgets", "Do it"]]);
  });

  test("a send that did not go through: the reason, the text kept in the field, Try again", async () => {
    const { vue, sent } = await shown(state("widgets", { envoi: { texte: "Keep me", raison: "the message did not reach GitHub: the network is down" } }));
    assert.deepEqual(texts(screen(vue), "erreur-fil"), [`${SENTENCES.notSent("the message did not reach GitHub: the network is down")}Try again`]);
    assert.equal(field(vue).value, "Keep me");
    screen(vue).dessous("button").find((one) => one.textContent === "Try again")!.click();
    await repos();
    assert.deepEqual(sent, [["widgets", "Keep me"]]);
  });

  test("a reading that failed: the reason and a way to read again", async () => {
    const { vue, watched } = await shown(state("widgets", { lecture: "the conversation could not be read from GitHub: the network is down" }));
    assert.match(texts(screen(vue), "erreur-fil")[0] ?? "", /^The conversation could not be read: the conversation could not be read from GitHub/);
    screen(vue).dessous("button").find((one) => one.textContent === "Try again")!.click();
    await repos();
    assert.deepEqual(watched, ["widgets", "widgets"]);
  });

  test("the quota pause: said with its end", async () => {
    const { vue } = await shown(state("widgets", { pause: "2026-12-26T10:30:00.000Z" }));
    assert.match(texts(screen(vue), "pause")[0] ?? "", /^GitHub's quota is used up until \d\d:\d\d, so nothing is read or sent until then\.$/);
  });
});

describe("sending, drafts and links", () => {
  test("Send posts the field's text, empties it, and the answer arrives in the same screen by surSecond", async () => {
    const { vue, enter, openSecond, sent } = await onThePhone();
    await enter("widgets");
    await openSecond();
    field(vue).value = "Move the message under the field";
    field(vue).declencher("input");
    sendButton(vue).click();
    await repos();
    assert.deepEqual(sent, [["widgets", "Move the message under the field"]]);
    assert.equal(field(vue).value, "");
    assert.deepEqual(texts(screen(vue), "attente"), [SENTENCES.answering]);
    vue.dire("surSecond", "widgets", state("widgets", { messages: [message("m1", "chef", "Move the message under the field", { etat: "answered" }), message("m2", "second", "Done.")] }));
    assert.deepEqual(texts(screen(vue), "attente"), []);
    assert.equal(screen(vue).descendants().filter((one) => one.dataset.id === "m2").length, 1);
  });

  test("an empty field sends nothing", async () => {
    const { vue, enter, openSecond, sent } = await onThePhone();
    await enter("widgets");
    await openSecond();
    field(vue).value = "   ";
    sendButton(vue).click();
    await repos();
    assert.deepEqual(sent, []);
  });

  test("a draft is kept per project, and back after the app is closed and opened again", async () => {
    const first = await onThePhone();
    await first.enter("widgets");
    await first.openSecond();
    field(first.vue).value = "half a thought";
    field(first.vue).declencher("input");
    await first.enter("gadgets");
    await first.openSecond();
    assert.equal(field(first.vue).value, "");
    field(first.vue).value = "another one";
    field(first.vue).declencher("input");
    await first.enter("widgets");
    await first.openSecond();
    assert.equal(field(first.vue).value, "half a thought");
    const again = await onThePhone({}, first.storage);
    await again.enter("gadgets");
    await again.openSecond();
    assert.equal(field(again.vue).value, "another one");
  });

  test("a link of an answer opens in the phone's browser, and the WebView does not navigate", async () => {
    const { vue, enter, openSecond, opened } = await onThePhone();
    await enter("widgets");
    await openSecond();
    vue.dire("surSecond", "widgets", state("widgets", { messages: [message("a", "second", "See [the PR](https://github.com/acme/widgets/pull/9) and javascript:alert(1) and [x](javascript:alert(1))")] }));
    const links = screen(vue).dessous("a");
    assert.deepEqual(links.map((one) => one.textContent), ["the PR"]);
    let prevented = false;
    links[0]!.declencher("click", { preventDefault: () => void (prevented = true) });
    await repos();
    assert.equal(prevented, true);
    assert.deepEqual(opened, ["https://github.com/acme/widgets/pull/9"]);
  });
});

describe("a file or a photo attached to a message", () => {
  const withTheLimit = async (channel: Parameters<typeof onThePhone>[0] = {}) => {
    const phone = await onThePhone(channel);
    await phone.enter("widgets");
    await phone.openSecond();
    phone.vue.dire("surSecond", "widgets", state("widgets", { limite: LIMIT }));
    return phone;
  };
  const buttonOf = (vue: Played, wording: string) => screen(vue).dessous("button").find((one) => one.textContent === wording) ?? assert.fail(`no ${wording}`);
  const pickers = (vue: Played) => screen(vue).dessous("input");
  const pick = async (vue: Played, which: number, ...files: ReturnType<typeof file>[]) => {
    const picker = pickers(vue)[which] ?? assert.fail("no picker");
    Object.assign(picker, { files });
    picker.declencher("change");
    await repos();
  };
  const chips = (vue: Played) => texts(screen(vue), "piece");

  test("Attach is shown in the field before Send; it opens the picker of files and photos, and Camera the phone's camera", async () => {
    const { vue } = await withTheLimit();
    const foot = screen(vue).descendants().find((one) => one.className === "pied-fil") ?? assert.fail("no field");
    assert.deepEqual(foot.dessous("button").map((one) => one.textContent), ["Attach", "Camera", "Send"]);
    assert.equal(buttonOf(vue, "Attach").dataset.taille, "grand");
    const [files, camera] = pickers(vue);
    assert.deepEqual([files?.type, files?.multiple, files?.hidden, camera?.accept, camera?.capture], ["file", true, true, "image/*", "environment"]);
    let opened = 0;
    files!.addEventListener("click", () => void opened++);
    buttonOf(vue, "Attach").click();
    assert.equal(opened, 1);
  });

  test("a file is attached, shown by its name and size, and removed with Remove", async () => {
    const { vue } = await withTheLimit();
    await pick(vue, 0, file("notes.pdf", "application/pdf", 3 * 1024), file("photo.jpg", "image/jpeg", 2 * 1024 * 1024));
    assert.deepEqual(chips(vue), ["notes.pdf · 3 KiB", "photo.jpg · 2 MiB"]);
    const remove = screen(vue).dessous("button").find((one) => one.ariaLabel === "Remove notes.pdf") ?? assert.fail("no Remove");
    remove.click();
    assert.deepEqual(chips(vue), ["photo.jpg · 2 MiB"]);
  });

  test("a file over the limit is refused before sending, with the limit in the sentence, and is not attached", async () => {
    const { vue, sent } = await withTheLimit();
    await pick(vue, 0, file("huge.jpg", "image/jpeg", 6.2 * 1024 * 1024));
    assert.deepEqual(texts(screen(vue), "refus-piece"), [SENTENCES.tooBig("huge.jpg", 6.2 * 1024 * 1024, LIMIT.octets)]);
    assert.equal(SENTENCES.tooBig("huge.jpg", 6.2 * 1024 * 1024, LIMIT.octets), "The file huge.jpg is 6.2 MiB, over the limit of 5 MiB: it was not attached.");
    assert.deepEqual(chips(vue), []);
    sendButton(vue).click();
    await repos();
    assert.deepEqual(sent, []);
  });

  test("more files than a message holds are refused with the count", async () => {
    const { vue } = await withTheLimit();
    await pick(vue, 1, ...[1, 2, 3, 4, 5].map((n) => file(`p${n}.jpg`, "image/jpeg", 10)));
    assert.equal(chips(vue).length, 4);
    assert.deepEqual(texts(screen(vue), "refus-piece"), [SENTENCES.tooMany(4)]);
  });

  test("the message carries the files: Send gives the bridge their name, type and base64, then the field is clear", async () => {
    const { vue, carried, sent } = await withTheLimit();
    field(vue).value = "What is wrong here?";
    await pick(vue, 0, file("screen.png", "image/png", 5));
    sendButton(vue).click();
    await repos();
    assert.deepEqual(sent, [["widgets", "What is wrong here?"]]);
    assert.deepEqual(carried, [[{ name: "screen.png", type: "image/png", base64: Buffer.from("xxxxx").toString("base64") }]]);
    assert.deepEqual(chips(vue), []);
  });

  test("a file alone can be sent; a send that fails keeps the file attached", async () => {
    const { vue, sent } = await withTheLimit({ send: (project) => state(project, { limite: LIMIT, envoi: { texte: "", raison: "the network is down" } }) });
    await pick(vue, 0, file("a.zip", "application/zip", 5));
    sendButton(vue).click();
    await repos();
    assert.deepEqual(sent, [["widgets", ""]]);
    assert.deepEqual(chips(vue), ["a.zip · 1 KiB"]);
  });

  test("a photo appears as a thumbnail in the conversation, another file by its name", async () => {
    const { vue } = await withTheLimit();
    vue.dire("surSecond", "widgets", state("widgets", { limite: LIMIT, messages: [message("a", "chef", "Look", { pieces: [{ nom: "screen.png", octets: 2048, vignette: "data:image/png;base64,AAAA" }, { nom: "notes.pdf", octets: 4096 }] })] }));
    const thumbnails = screen(vue).dessous("img");
    assert.deepEqual(thumbnails.map((one) => [one.src, one.alt, one.className]), [["data:image/png;base64,AAAA", "screen.png", "vignette"]]);
    assert.deepEqual(chips(vue), ["notes.pdf · 4 KiB"]);
  });

  test("nothing can be attached before the channel's limit is known", async () => {
    const { vue, enter, openSecond } = await onThePhone();
    await enter("widgets");
    await openSecond();
    assert.equal(buttonOf(vue, "Attach").disabled, true);
  });
});

describe("the desktop is untouched", () => {
  test("on a wide screen with no phone, there is no Second entry and the phone's screen stays hidden", async () => {
    const vue = await playTheVue({ demarrage: () => ({ configuration: forTheBar({ chemin: "app.json", projets: PROJECTS }, () => true), palette: PALETTE, exemple: EXAMPLE, rubriques: HEADINGS, gestes: {}, calibrage: { modeles: MODELS, efforts: EFFORTS } }), espace: () => [] });
    assert.equal(vue.element("second-telephone").hidden, true);
  });
});
