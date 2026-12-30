// Les règles que le rôle du second (src/second/role.md) donne au second, une à une : l'attente se pose et se reprend par
// la commande de parking, sans bouton ni boîte ni SSH (#4116, #4129, #4262) ; un geste refusé pour son contenu est refait
// sans lui (#3997) ; un refus du geste lui-même est dit, jamais contourné (#3997) ; aucune donnée personnelle n'est écrite
// sur GitHub (#3997). Le fichier est livré avec l'app : launch.test.ts, package.test.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { ROLE_OF_SECOND } from "../../src/second/launch.ts";

const ROLE = readFileSync(ROLE_OF_SECOND, "utf8");

describe("le rôle du second : mettre en attente et reprendre", () => {
  test("le rôle ne renvoie ni vers un bouton ni vers la boîte pour mettre en attente", () => {
    const start = ROLE.indexOf("Putting a ticket on hold");
    const section = ROLE.slice(ROLE.indexOf("A ticket that waits for someone else"));
    assert.ok(start >= 0);
    assert.ok(!/ssh/i.test(section), "la section d'attente parle de SSH");
    assert.ok(!/needs the box|only runs on the box/i.test(section));
    assert.ok(!/brigade <name> (?:waiting|parked)/.test(section), "la section d'attente dépend encore d'une commande de la boîte");
    assert.ok(/not need the box|without the box|no box/i.test(section), "le rôle ne dit pas que l'attente se passe de la boîte");
  });

  test("le second parque par la commande de parking — qui, quoi, jusqu'à quand —, sans `waiting set` ni étiquette posée à la main", () => {
    assert.ok(!/waiting set/.test(ROLE), "le rôle renvoie encore vers la commande `waiting set`, qui exige la boîte");
    assert.match(ROLE, /<the parking command> park <owner>\/<repo>#<ticket> --who '<who>' --what '<what>' --until <YYYY-MM-DD>/, "le rôle ne donne pas la commande de parking");
    assert.ok(!/--add-label waiting/.test(ROLE), "le rôle pose encore l'étiquette waiting à la main, hors du chemin de l'app");
    assert.ok(!ROLE.includes("<!-- brigade:waiting"), "le rôle écrit encore le commentaire marqué à la main, hors du chemin de l'app");
  });

  test("le second parque à toute étape — un ticket pris ou en pass compris — et ne refuse qu'un ticket déjà parqué", () => {
    assert.match(ROLE, /A ticket is parked from any step/);
    assert.match(ROLE, /Do not put on hold a ticket that already carries `parked`/);
    assert.doesNotMatch(ROLE, /`taken` or `in-pass`/, "le rôle refuse encore un ticket pris ou en pass");
  });

  test("reprendre une carte et « c'est arrivé » passent par la commande de parking, sans `waiting resume`", () => {
    assert.ok(!/waiting resume/.test(ROLE), "le rôle renvoie encore vers `waiting resume`, qui exige la boîte");
    assert.match(ROLE, /<the parking command> unpark <owner>\/<repo>#<ticket>/, "le rôle ne dit pas de déparquer par la commande de parking");
    assert.ok(!/--remove-label waiting/.test(ROLE), "le rôle retire encore l'étiquette waiting à la main, hors du chemin de l'app");
    assert.ok(!/brigade <name> waiting/.test(ROLE), "le rôle cite encore une commande `brigade <name> waiting`");
  });
});

describe("le rôle du second : refus pour le contenu", () => {
  test("distingue le refus du contenu de celui du geste", () => {
    assert.match(ROLE, /refused (because of|for) (its|the) content/i);
  });

  test("retire le contenu et refait le geste", () => {
    assert.match(ROLE, /content[^.\n]*(remove|strip|drop)|(remove|strip|drop)[^.\n]*content/i);
    assert.match(ROLE, /(make|makes|redo|do|retry|retries)[^.\n]*(gesture|it)[^.\n]*again|again[^.\n]*gesture|redo/i);
  });

  test("le dit au chef en une ligne et ne demande aucun accord", () => {
    assert.match(ROLE, /one line/i);
    assert.match(ROLE, /never ask[^.\n]*(approval|agreement|ok)|without (asking|an approval)/i);
  });
});

describe("le rôle du second : refus du geste", () => {
  test("un refus est dit, jamais contourné, et le geste du chef est donné", () => {
    assert.match(ROLE, /A refusal is said, in one sentence/);
    assert.match(ROLE, /Never a silent refusal/);
    assert.match(ROLE, /You do not work around it/);
    assert.match(ROLE, /the exact command to run themselves with `!`, or the approval to give/);
  });
});

describe("le rôle du second : aucune donnée personnelle sur GitHub", () => {
  test("interdit de nommer une personne privée dans un ticket ou un commentaire", () => {
    assert.match(ROLE, /(never|no|not)[^.\n]*(name|names|naming)[^.\n]*(famil|patient|end user|individual|private)/i);
    assert.match(ROLE, /issues?[^.\n]*comments?|comments?[^.\n]*issues?/i);
  });

  test("interdit e-mails et numéros de téléphone", () => {
    assert.match(ROLE, /e-?mail/i);
    assert.match(ROLE, /phone/i);
  });

  test("dit de désigner par le rôle ou par un pointeur hors GitHub", () => {
    assert.match(ROLE, /a family|the client's user/i);
    assert.match(ROLE, /pointer|outside GitHub/i);
  });
});

describe("le rôle du second : la direction du projet", () => {
  test("la section Direction a ses trois parties et le second la tient à jour", () => {
    assert.match(ROLE, /## Direction/);
    assert.match(ROLE, /### Next milestones/);
    assert.match(ROLE, /### Out of scope/);
    assert.match(ROLE, /in the same turn/);
  });

  test("à l'ouverture, moins d'une semaine de travail : propose des tickets, dépose sur le oui", () => {
    assert.match(ROLE, /less than about a week of work/);
    assert.match(ROLE, /approximate/i);
    assert.match(ROLE, /Only on the chef's yes/);
    assert.match(ROLE, /`product` \+ `triage` \+ one `prio:`/);
  });

  test("direction muette : questions de long terme d'un coup", () => {
    assert.match(ROLE, /a few long-term questions at once/);
  });

  test("preuve de concept : format exact, seulement les tickets qui la rapprochent, case cochée dans le même tour", () => {
    assert.match(ROLE, /### Proof of concept\n\nEnd to end: <one sentence: from what the user does to what they get>\n\n- \[ \] runs end to end/);
    assert.match(ROLE, /`- \*\*Play\*\* :` binding/);
    assert.match(ROLE, /only tickets that bring the proof of concept closer/);
    assert.match(ROLE, /keep it as an `idea`/);
    assert.match(ROLE, /size check below does not run while the box is unchecked/);
    assert.match(ROLE, /you check it \*\*in the same turn\*\*/);
    assert.match(ROLE, /no `### Proof of concept` subsection is not in this phase/);
  });

  test("le mode réflexe autorise la lecture d'ouverture", () => {
    assert.match(ROLE, /no reading of the product doc — except the opening check/);
  });

  test("le doc du second dit la même chose", () => {
    const doc = readFileSync(new URL("../../../docs/app.md", import.meta.url), "utf8");
    assert.match(doc, /`## Direction`/);
    assert.match(doc, /less than about a week of work/);
    assert.match(doc, /long-term questions at once/);
    assert.match(doc, /`### Proof of concept`/);
  });
});

test("le second qui prend une tâche de cook lit d'abord les points d'entrée et les interfaces, l'intérieur d'un service seulement s'il le touche (#6443)", () => {
  const section = ROLE.slice(ROLE.indexOf("## When the second takes a cook's task"), ROLE.indexOf("## The \"non-code product files\" exception"));
  assert.match(section, /Read the code from its entry points and its services' interfaces/);
  assert.match(section, /Open a service's internal files only when the task touches that service/);
});
