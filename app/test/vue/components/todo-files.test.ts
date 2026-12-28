// The answer field of a TODO card takes files (#6013): the control, the list, the files asked for, what is said before sending, and
// the whole answer on the branch.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, test } from "node:test";
import { answerOnGithub } from "../../../src/board-actions/answer-github.ts";
import { cardOfChefOfTodo, type Answer, type AnswerFile } from "../../../src/card-todo.ts";
import { GITHUB_FILE_LIMIT } from "../../../src/code-host/github.ts";
import { REPOS, setCardOfTodo, ADD_THIS_FILE, REMOVE_FILE } from "../../../src/vue/components/card/todo.js";
import { ADD_FILES } from "../../../src/vue/lexicon.js";
import { FILE_LIMIT } from "../../../src/vue/components/card/todo-files.js";
import { Fake, repos } from "../../helpers/false-vue.ts";

const doc = { createElement: (balise: string) => new Fake(balise) };
const PARK = "Which voice?\n- [resume] Keep this one\n\n<!-- brigade:files branch=cook/9-github -->";
const TEXT = "Parked for the chef by its cook: Which voice?\n- [resume] Keep this one";
const CHEF = { sorte: "blocked", texte: TEXT, branche: "cook/9-github", fichiers: [{ chemin: "assets/_inbox/intro.ogg", quoi: "the intro" }, { chemin: "assets/_inbox/outro.ogg", quoi: "the outro" }] };
const file = (nom: string, size: number, pour?: string): AnswerFile => ({ nom, ...(pour === undefined ? {} : { pour }), octets: new Uint8Array(size) });

function set(chef: object, attached: ReturnType<typeof file>[] = [], extra: Record<string, unknown> = {}, posees: Record<string, unknown> = {}) {
  const card = cardOfChefOfTodo(chef as never) ?? assert.fail("pas de carte");
  const sent: Answer[] = [];
  const actions = { repondre: (answer: Answer) => void sent.push(answer), ecrire: () => {}, demander: () => {}, ...extra };
  const root = (setCardOfTodo(doc, 9, card, REPOS, { brouillon: "Here", cle: "p#9", fichiers: attached, ...posees }, actions as never) as Fake[])[0] ?? assert.fail("rien de posé");
  return { root, sent };
}
const buttons = (root: Fake, text: string) => root.dessous("button").filter((one) => one.textContent === text);
const picker = (root: Fake) => root.dessous("input").find((one) => one.type === "file");

describe("le champ de réponse d'une carte de TODO prend des fichiers (#6013)", () => {
  test("un bouton « Add files », la liste des fichiers joints (nom, taille, retrait) et l'état des fichiers demandés", () => {
    const { root } = set(CHEF, [file("intro.ogg", 2048)]);
    assert.equal(buttons(root, ADD_FILES).length, 1);
    const attached = root.dessous("ul").find((one) => one.className === "fichiers-joints") ?? assert.fail("pas de liste");
    assert.match(attached.textContent, /intro\.ogg2 KBRemove/);
    const asked = root.dessous("li").filter((one) => one.dataset.etat !== undefined);
    assert.deepEqual(asked.map((one) => one.dataset.etat), ["donne", "manquant"]);
    assert.match(asked[0]!.textContent, /given: intro\.ogg/);
    assert.match(asked[1]!.textContent, /outro\.ogg.*missing/);
    assert.equal(buttons(asked[1]!, ADD_THIS_FILE).length, 1);
    assert.equal(buttons(asked[0]!, ADD_THIS_FILE).length, 0);
  });

  test("le sélecteur de fichiers du système s'ouvre, et ce qu'il rend est joint ; « Remove » retire", async () => {
    const added: unknown[][] = [];
    const removed: number[] = [];
    const { root } = set(CHEF, [file("a.ogg", 3)], { joindre: (files: unknown[]) => void added.push(files), retirer: (rank: number) => void removed.push(rank) });
    const input = picker(root) ?? assert.fail("pas de sélecteur");
    let opened = 0;
    Object.assign(input, { click: () => void (opened += 1), files: [{ name: "b.ogg", arrayBuffer: async () => new Uint8Array([1, 2]).buffer }] });
    buttons(root, ADD_FILES)[0]!.click();
    assert.equal(opened, 1);
    input.declencher("change");
    await repos();
    assert.deepEqual(added, [[{ nom: "b.ogg", octets: new Uint8Array([1, 2]) }]]);
    // The row's own `Add` gives the file for that path.
    buttons(root, ADD_THIS_FILE)[1]!.click();
    Object.assign(input, { files: [{ name: "voice.ogg", arrayBuffer: async () => new Uint8Array([9]).buffer }] });
    input.declencher("change");
    await repos();
    assert.equal((added[1]![0] as unknown as { pour: string }).pour, "assets/_inbox/outro.ogg");
    buttons(root, REMOVE_FILE)[0]!.click();
    assert.deepEqual(removed, [0]);
  });

  test("avec ses fichiers demandés donnés, la réponse part avec ses fichiers", () => {
    const given = [file("intro.ogg", 3), file("outro.ogg", 4)];
    const { root, sent } = set(CHEF, given);
    root.dessous("div").find((one) => one.className === "phrase")?.dessous("button")[0]?.click();
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0]!.fichiers, given);
  });

  test("un fichier demandé manquant se dit dans le champ, et rien ne part (le texte comme un choix)", () => {
    const { root, sent } = set(CHEF, [file("intro.ogg", 3)]);
    root.dessous("div").find((one) => one.className === "phrase")?.dessous("button")[0]?.click();
    root.dessous("button").find((one) => one.className === "choix")?.click();
    assert.deepEqual(sent, []);
    const said = root.dessous("p").find((one) => one.className.includes("refus-fichiers")) ?? assert.fail("rien de dit");
    assert.equal(said.hidden, false);
    assert.match(said.textContent, /^Nothing was sent: assets\/_inbox\/outro\.ogg is asked for and not given/);
  });

  test("un fichier au-delà de la limite se dit dans le champ, et rien ne part", () => {
    assert.equal(FILE_LIMIT.bytes, GITHUB_FILE_LIMIT.bytes);
    assert.equal(FILE_LIMIT.label, GITHUB_FILE_LIMIT.label);
    const big = { nom: "big.ogg", octets: { length: FILE_LIMIT.bytes + 1 } as unknown as Uint8Array };
    const { root, sent } = set({ ...CHEF, fichiers: [] }, [big]);
    root.dessous("div").find((one) => one.className === "phrase")?.dessous("button")[0]?.click();
    assert.deepEqual(sent, []);
    assert.match(root.dessous("p").find((one) => one.className.includes("refus-fichiers"))?.textContent ?? "", /big\.ogg is over the 100 MB limit/);
  });

  test("un projet en lecture seule n'a aucun contrôle de fichiers ; une carte qui n'en prend pas non plus", () => {
    const { root } = set(CHEF, [], {}, { lectureSeule: true });
    assert.equal(buttons(root, ADD_FILES).length, 0);
    assert.equal(picker(root), undefined);
    const plain = set({ sorte: "blocked", texte: TEXT }).root;
    assert.equal(buttons(plain, ADD_FILES).length, 0);
  });
});

// A fake GitHub: the Git Data API of one branch, the issue's comments and labels.
function fakeGitHub() {
  const written = new Map<string, string>();
  const comments: string[] = [];
  let head = "base0";
  const commits = new Map<string, string[]>();
  const lire = async (path: string) => {
    if (path.includes("/git/ref/heads/")) return { status: 200, data: { object: { sha: head } } };
    if (path.includes("/git/commits/")) return { status: 200, data: { sha: head, message: "base", tree: { sha: "t0" } } };
    return { status: 200, data: [] };
  };
  const ecrire = async (method: string, path: string, body?: unknown) => {
    const b = (body ?? {}) as Record<string, any>;
    if (path.endsWith("/git/blobs")) { const sha = `blob${written.size}`; written.set(sha, b.content); return { status: 201, data: { sha } }; }
    if (path.endsWith("/git/trees")) { const sha = "tree1"; commits.set(sha, b.tree.map((one: any) => one.path)); return { status: 201, data: { sha } }; }
    if (path.endsWith("/git/commits")) return { status: 201, data: { sha: "c1", paths: commits.get(b.tree) } };
    if (path.includes("/git/refs/heads/")) { head = b.sha; return { status: 200, data: {} }; }
    if (path.endsWith("/comments")) { comments.push(b.body); return { status: 201, data: { id: 77 } }; }
    return { status: 200, data: {} };
  };
  return { client: { lire, ecrire } as never, written, comments, commits, head: () => head };
}

describe("la réponse avec deux fichiers, de bout en bout (#6013)", () => {
  test("le texte et deux fichiers : les fichiers sont sur la branche du ticket dans leur dossier, et le commentaire les liste", async () => {
    const host = fakeGitHub();
    const chef = { ...CHEF };
    const card = cardOfChefOfTodo(chef) ?? assert.fail("pas de carte");
    const rendered = await answerOnGithub({ depot: "o/r", ticket: 9, chef, reponse: { question: card.question, texte: "Here they are", fichiers: [file("intro.ogg", 3), file("outro.ogg", 4)] }, client: host.client });
    assert.ok("repondue" in rendered, JSON.stringify(rendered));
    assert.equal(host.written.size, 2);
    assert.deepEqual([...host.commits.values()][0], ["assets/_inbox/intro.ogg", "assets/_inbox/outro.ogg"]);
    assert.equal(host.head(), "c1");
    assert.match(host.comments[0]!, /Here they are\n\nFiles written on cook\/9-github \(commit c1\):\n- `assets\/_inbox\/intro\.ogg`\n- `assets\/_inbox\/outro\.ogg`/);
  });

  test("sur le téléphone, le champ est le même, et la WebView garde le sélecteur de fichiers du système", () => {
    const java = fileURLToPath(new URL("../../../android/natif/app/src/main/java/com/github/benomite/brigade", import.meta.url));
    const activity = readFileSync(`${java}/MainActivity.java`, "utf8");
    // Capacitor's own web chrome client implements `onShowFileChooser` for `<input type="file">`: the activity must not replace it
    // with one that does not.
    assert.doesNotMatch(activity, /setWebChromeClient/);
    assert.doesNotMatch(activity, /WebChromeClient/);
    assert.match(readFileSync(new URL("../../../src/vue/home/question.js", import.meta.url), "utf8"), /components\/card\/todo\.js/);
  });
});
