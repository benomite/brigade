// The kitchen's gestures as one command (#5758): what an agent, a person's session or the setup runs to read and write tickets and deliveries.
// The command speaks Brigade's words and plays them through the project's ticket store and code host: here the real GitHub adapters, over a
// recorded transport, so what goes out is what the provider receives. Nothing names a `gh` command.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { catalogOf, run, USAGE, type World } from "../../src/gestures/gestures.ts";
import { commandOf, contextOfGestures } from "../../src/gestures/context.ts";
import { hooksOfGestures } from "../../src/gestures/hook-of-gestures.ts";
import { providersFromEnvironment, codeHostOf, ticketStoreOf } from "../../src/gestures/providers.ts";
import { wordsOf } from "../../src/gestures/words.ts";

type Sent = { method: string; path: string; body?: unknown };
function world(options: { reads?: Record<string, unknown>; status?: (sent: Sent) => number; answers?: (sent: Sent) => unknown } = {}) {
  const sent: Sent[] = [], told: string[] = [], complained: string[] = [];
  const read = async (path: string): Promise<unknown> => {
    const key = Object.keys(options.reads ?? {}).find((one) => path.startsWith(one));
    if (key === undefined) throw new Error(`nothing to read at ${path}`);
    return options.reads?.[key];
  };
  const write = async (method: "POST" | "DELETE" | "PUT" | "PATCH", path: string, body?: unknown) => {
    const one: Sent = { method, path, ...(body === undefined ? {} : { body }) };
    sent.push(one);
    return { status: options.status?.(one) ?? 200, data: options.answers?.(one) ?? { number: 5, html_url: "https://example.org/o/r/issues/5" } };
  };
  const files: Record<string, string> = {};
  const w: World = {
    store: ticketStoreOf("github", "o/r", read, write), host: codeHostOf("github", "o/r", read, write),
    account: async () => "chef", file: (path) => files[path] ?? "", tell: (line) => void told.push(line), complain: (line) => void complained.push(line),
  };
  return { w, sent, told, complained, files };
}

describe("la commande des gestes : écrire sur un ticket", () => {
  test("commenter, poser et retirer des labels, ouvrir, fermer, rouvrir", async () => {
    const { w, sent, told } = world();
    assert.equal(await run(["ticket", "comment", "5", "--body", "line one\nline two"], w), 0);
    assert.equal(await run(["ticket", "label", "5", "--add", "prio:1", "--add", "product", "--remove", "idea"], w), 0);
    assert.equal(await run(["ticket", "open", "--title", "T", "--body", "B", "--label", "idea"], w), 0);
    assert.equal(await run(["ticket", "close", "5"], w), 0);
    assert.equal(await run(["ticket", "reopen", "5"], w), 0);
    assert.deepEqual(sent, [
      { method: "POST", path: "/repos/o/r/issues/5/comments", body: { body: "line one\nline two" } },
      { method: "POST", path: "/repos/o/r/issues/5/labels", body: { labels: ["prio:1"] } },
      { method: "POST", path: "/repos/o/r/issues/5/labels", body: { labels: ["product"] } },
      { method: "DELETE", path: "/repos/o/r/issues/5/labels/idea" },
      { method: "POST", path: "/repos/o/r/issues", body: { title: "T", body: "B", labels: ["idea"] } },
      { method: "PATCH", path: "/repos/o/r/issues/5", body: { state: "closed" } },
      { method: "PATCH", path: "/repos/o/r/issues/5", body: { state: "open" } },
    ]);
    assert.ok(told.includes("opened #5 https://example.org/o/r/issues/5"));
  });

  test("un refus du fournisseur est dit mot pour mot, code de sortie 1, et rien n'est annoncé fait", async () => {
    const { w, told, complained } = world({ status: () => 403, answers: () => ({ message: "Resource not accessible" }) });
    assert.equal(await run(["ticket", "comment", "5", "--body", "x"], w), 1);
    assert.deepEqual(told, []);
    assert.deepEqual(complained, ["refused (HTTP 403) — Resource not accessible"]);
  });

  test("une commande mal formée dit la forme, code 2, et n'écrit rien", async () => {
    const { w, sent, complained } = world();
    for (const args of [[], ["ticket"], ["ticket", "comment", "5"], ["ticket", "comment", "x", "--body", "b"], ["ticket", "comment", "5", "--body"], ["ticket", "comment", "5", "--nope", "x"], ["ticket", "label", "5"], ["ticket", "open", "--title", "T"], ["ticket", "close", "5", "6"], ["delivery", "merge", "5"], ["delivery", "open", "--head", "h"], ["account"], ["elsewhere", "read", "1"]]) {
      assert.equal(await run(args, w), 2, args.join(" "));
    }
    assert.deepEqual(sent, []);
    assert.ok(complained.every((line) => line === USAGE));
  });
});

describe("la commande des gestes : lire", () => {
  test("un ticket : son titre, son état, ses labels, son corps et chaque commentaire avec son auteur", async () => {
    const { w, told } = world({
      reads: {
        "/repos/o/r/issues/7/comments": [{ user: { login: "kitchen" }, author_association: "OWNER", created_at: "2026-12-14", body: "Parked for the chef: which one?" }],
        "/repos/o/r/issues/7": { number: 7, title: "A title", state: "open", user: { login: "chef" }, labels: [{ name: "parked:chef" }], body: "The body" },
      },
    });
    assert.equal(await run(["ticket", "read", "7"], w), 0);
    assert.equal(told.length, 1);
    assert.match(told[0] ?? "", /^#7 A title \[open\] — ticket by chef\nlabels: parked:chef\n\nThe body\n\n--- comment by kitchen \[OWNER\] \(2026-12-14\)\nParked for the chef: which one\?$/);
  });

  test("la liste d'un label garde l'ordre du magasin et laisse les livraisons de côté", async () => {
    const { w, told } = world({ reads: { "/repos/o/r/issues?state=open&labels=parked:chef": [{ number: 3, state: "open", title: "Old", labels: [{ name: "parked:chef" }] }, { number: 9, state: "open", title: "A delivery", pull_request: {}, labels: [] }, { number: 4, state: "open", title: "New", labels: [{ name: "parked:chef" }] }] } });
    assert.equal(await run(["ticket", "list", "--label", "parked:chef"], w), 0);
    assert.deepEqual(told, ["#3 [open] Old (parked:chef)", "#4 [open] New (parked:chef)"]);
  });

  test("une livraison : ses checks en une ligne ; la liste cherche sur les livraisons seulement", async () => {
    const { w, told } = world({
      reads: {
        "/repos/o/r/pulls/9": { number: 9, title: "Delivery", state: "open", user: { login: "kitchen" }, labels: [], body: "Closes #7", head: { ref: "cook/7", sha: "abc" }, base: { ref: "main" } },
        "/repos/o/r/issues/9/comments": [],
        "/repos/o/r/commits/abc/check-runs": { check_runs: [{ status: "completed", conclusion: "success" }, { status: "completed", conclusion: "failure" }, { status: "in_progress", conclusion: null }] },
        "/repos/o/r/commits/abc/status": {},
        "/search/issues?q=repo%3Ao%2Fr%20is%3Apr%20is%3Aopen%207": { items: [{ number: 9, state: "open", title: "Delivery", labels: [] }] },
      },
    });
    assert.equal(await run(["delivery", "read", "9"], w), 0);
    assert.match(told[0] ?? "", /branch: cook\/7 → main/);
    assert.equal(told[1], "\nchecks: 1 passed, 1 failed, 1 pending");
    assert.equal(await run(["delivery", "list", "--search", "7"], w), 0);
    assert.equal(told[2], "#9 [open] Delivery");
  });

  test("`--all` fait chercher ouverts et fermés, sur les tickets comme sur les livraisons ; une option inconnue est refusée", async () => {
    const { w, told, complained } = world({
      reads: {
        "/search/issues?q=repo%3Ao%2Fr%20is%3Aissue%20dup": { items: [{ number: 2, state: "closed", title: "Closed dup", labels: [] }] },
        "/search/issues?q=repo%3Ao%2Fr%20is%3Apr%20dup": { items: [{ number: 8, state: "closed", title: "Old delivery", labels: [] }] },
        "/search/issues?q=repo%3Ao%2Fr": { items: [{ number: 1, state: "closed", title: "Any", labels: [] }] },
      },
    });
    assert.equal(await run(["ticket", "list", "--search", "dup", "--all"], w), 0);
    assert.equal(await run(["delivery", "list", "--search", "dup", "--all"], w), 0);
    assert.equal(await run(["ticket", "list", "--all"], w), 0);
    assert.deepEqual(told.slice(0, 2), ["#2 [closed] Closed dup", "#8 [closed] Old delivery"]);
    assert.equal(await run(["ticket", "list", "--nope"], w), 2);
    assert.deepEqual(complained, [USAGE]);
  });

  test("le compte : qui est connecté, ou un refus ; le dépôt : sa branche et ce qu'on peut y faire", async () => {
    const { w, told, complained } = world({ reads: { "/repos/o/r": { full_name: "o/r", default_branch: "main", private: true, permissions: { push: true } } } });
    assert.equal(await run(["account", "status"], w), 0);
    assert.equal(await run(["account", "repository"], w), 0);
    assert.deepEqual(told, ["signed in as chef", "o/r — base main, private, you can write"]);
    assert.equal(await run(["account", "status"], { ...w, account: async () => null }), 1);
    assert.match(complained.at(-1) ?? "", /not signed in/);
  });
});

describe("la commande des gestes : livrer", () => {
  test("ouvre une livraison depuis une branche, vers sa base, avec son texte", async () => {
    const { w, sent, told } = world({ reads: { "/repos/o/r/pulls?state=open": [] }, answers: () => ({ number: 12, html_url: "https://example.org/o/r/pull/12" }) });
    assert.equal(await run(["delivery", "open", "--head", "brigade/init", "--base", "main", "--title", "Set up", "--body", "Closes #1"], w), 0);
    assert.deepEqual(sent, [{ method: "POST", path: "/repos/o/r/pulls", body: { head: "brigade/init", base: "main", title: "Set up", body: "Closes #1" } }]);
    assert.deepEqual(told, ["opened #12 https://example.org/o/r/pull/12"]);
  });

  test("une livraison déjà ouverte depuis cette branche est la réponse : aucune seconde n'est ouverte", async () => {
    const { w, sent, told } = world({ reads: { "/repos/o/r/pulls?state=open": [{ number: 3, html_url: "https://example.org/o/r/pull/3", head: { ref: "brigade/init" } }] } });
    assert.equal(await run(["delivery", "open", "--head", "brigade/init", "--base", "main", "--title", "T", "--body", "B"], w), 0);
    assert.deepEqual(sent, []);
    assert.deepEqual(told, ["already open: #3 https://example.org/o/r/pull/3"]);
  });

  test("commenter, fermer et rouvrir une livraison", async () => {
    const { w, sent } = world();
    await run(["delivery", "comment", "9", "--body", "hi"], w);
    await run(["delivery", "close", "9"], w);
    await run(["delivery", "reopen", "9"], w);
    assert.deepEqual(sent, [
      { method: "POST", path: "/repos/o/r/issues/9/comments", body: { body: "hi" } },
      { method: "PATCH", path: "/repos/o/r/pulls/9", body: { state: "closed" } },
      { method: "PATCH", path: "/repos/o/r/pulls/9", body: { state: "open" } },
    ]);
  });
});

describe("la commande des gestes : poser les labels du catalogue", () => {
  const CATALOGUE = "fix\tff0000\tA bug\nidea\t00ff00\tAn idea\n";
  test("chaque label est créé s'il manque, sa description corrigée s'il est là (la couleur reste)", async () => {
    const { w, sent, files, told } = world({ reads: { "/repos/o/r/labels": [] }, status: (one) => (one.method === "POST" && (one.body as { name?: string }).name === "idea" ? 422 : 200) });
    files["labels.tsv"] = CATALOGUE;
    assert.equal(await run(["ticket", "ensure-labels", "labels.tsv"], w), 0);
    assert.deepEqual(sent, [
      { method: "POST", path: "/repos/o/r/labels", body: { name: "fix", color: "ff0000", description: "A bug" } },
      { method: "POST", path: "/repos/o/r/labels", body: { name: "idea", color: "00ff00", description: "An idea" } },
      { method: "PATCH", path: "/repos/o/r/labels/idea", body: { description: "An idea" } },
    ]);
    assert.deepEqual(told, ["2 labels in place"]);
  });

  test("l'ancien label hors-cuisine est renommé en served-elsewhere, sauf si le nouveau est déjà là ; rien n'est supprimé", async () => {
    const renamed = world({ reads: { "/repos/o/r/labels": [{ name: "hors-cuisine" }, { name: "fire" }] } });
    renamed.files["c.tsv"] = "fix\tff0000\tA bug\n";
    await run(["ticket", "ensure-labels", "c.tsv"], renamed.w);
    assert.deepEqual(renamed.sent[0], { method: "PATCH", path: "/repos/o/r/labels/hors-cuisine", body: { new_name: "served-elsewhere" } });
    const kept = world({ reads: { "/repos/o/r/labels": [{ name: "served-elsewhere" }, { name: "hors-cuisine" }] } });
    kept.files["c.tsv"] = "fix\tff0000\tA bug\n";
    await run(["ticket", "ensure-labels", "c.tsv"], kept.w);
    assert.ok(kept.sent.every((one) => one.method !== "DELETE" && !JSON.stringify(one.body).includes("new_name")));
  });

  test("un label refusé arrête la pose et le dit", async () => {
    const { w, files, complained } = world({ reads: { "/repos/o/r/labels": [] }, status: () => 403 });
    files["c.tsv"] = CATALOGUE;
    assert.equal(await run(["ticket", "ensure-labels", "c.tsv"], w), 1);
    assert.match(complained.at(-1) ?? "", /refused \(HTTP 403\)/);
  });

  test("le catalogue : nom, couleur, description ; les lignes vides se sautent", () => {
    assert.deepEqual(catalogOf(CATALOGUE), [{ name: "fix", color: "ff0000", description: "A bug" }, { name: "idea", color: "00ff00", description: "An idea" }]);
  });
});

describe("les mots, le contexte et les fournisseurs", () => {
  test("une option inconnue ou sans valeur n'est pas une commande ; une option répétée garde chaque valeur", () => {
    assert.equal(wordsOf(["5", "--nope", "x"]), null);
    assert.equal(wordsOf(["5", "--body"]), null);
    const words = wordsOf(["5", "--add", "a", "--add", "b", "--all"]);
    assert.deepEqual(words?.positional, ["5"]);
    assert.deepEqual(words?.options.get("--add"), ["a", "b"]);
    assert.ok(words?.flags.has("--all"));
  });

  test("le contexte donne la commande exacte et ne nomme aucun fournisseur", () => {
    const text = contextOfGestures("o/r", "/usr/bin/node", "/app/gestures.ts", "/");
    assert.ok(text.includes(`${commandOf("o/r", "/usr/bin/node", "/app/gestures.ts", "/")} ticket read <n>`));
    assert.match(text, /ticket open --title/);
    assert.match(text, /delivery open --head/);
    assert.doesNotMatch(text, /\bgh\b|github/i);
  });

  test("le crochet de début de session rejoue `context <dépôt>` avec le node de ce poste", () => {
    const hooks = hooksOfGestures({ node: "/usr/bin/node", cible: { nom: "p", depot: "o/r" }, script: "/app/gestures.ts", separateur: "/" });
    const [only] = Object.values(hooks).flat();
    assert.equal(only?.hooks[0]?.command, "'/usr/bin/node' '/app/gestures.ts' 'context' 'o/r'");
  });

  test("sans rien déclarer, un projet est GitHub pour ses deux services ; GitLab se sert sur chacun, mélangé compris ; un nom que rien ne sert est refusé", () => {
    assert.deepEqual(providersFromEnvironment({}), { ticketStore: "github", codeHost: "github" });
    assert.deepEqual(providersFromEnvironment({ BRIGADE_TICKET_STORE: "gitlab" }), { ticketStore: "gitlab", codeHost: "github" });
    assert.deepEqual(providersFromEnvironment({ BRIGADE_CODE_HOST: "gitlab" }), { ticketStore: "github", codeHost: "gitlab" });
    assert.deepEqual(providersFromEnvironment({ BRIGADE_TICKET_STORE: "gitlab", BRIGADE_CODE_HOST: "gitlab" }), { ticketStore: "gitlab", codeHost: "gitlab" });
    assert.deepEqual(providersFromEnvironment({ BRIGADE_CODE_HOST: "notion" }), { refus: 'no code host "notion": Brigade serves github, gitlab' });
    assert.deepEqual(providersFromEnvironment({ BRIGADE_TICKET_STORE: "notion" }), { refus: 'no ticket store "notion": Brigade serves github, gitlab' });
  });
});
