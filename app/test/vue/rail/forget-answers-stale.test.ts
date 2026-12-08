// Les réponses et brouillons que les faits lus ne portent plus sont oubliés, ceux d'un autre projet jamais.
import assert from "node:assert/strict";
import { test } from "node:test";
import { forgetTheAnswersStale } from "../../../src/vue/rail/forget-answers-stale.js";

type Columns = Parameters<typeof forgetTheAnswersStale>[2];
const columns = [{ cartes: [{ ticket: 1, todo: { question: "Which?" } }, { ticket: 2, todo: { question: "New question?" } }] }] as unknown as Columns;

test("oublie la réponse d'une carte partie de TODO ou qui pose une autre question, garde les autres projets", () => {
  const answers = new Map<string, { question: string | null }>([["p#1", { question: "Which?" }], ["p#2", { question: "Old question?" }], ["p#3", { question: "Gone?" }], ["q#9", { question: "Elsewhere?" }]]);
  forgetTheAnswersStale({ answers, drafts: new Map(), questions: new Map() }, { nom: "p" }, columns);
  assert.deepEqual([...answers.keys()], ["p#1", "q#9"]);
});

test("un brouillon vide part avec sa carte, un brouillon écrit reste sur la carte résolue", () => {
  const drafts = new Map([["p#3", "  "], ["p#4", "my words"], ["q#5", ""]]);
  const questions = new Map<string, string | null>([["p#3", "Gone?"], ["p#4", "Gone too?"]]);
  forgetTheAnswersStale({ answers: new Map(), drafts, questions }, { nom: "p" }, columns);
  assert.deepEqual([...drafts.keys()], ["p#4", "q#5"]);
  assert.deepEqual([...questions.keys()], ["p#4"]);
});
