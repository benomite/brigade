// The context the app gives the second for a "why are we blocked" question (app/src/second/context-of-blockage.ts, #4121):
// the project view first (banners, rail cards), what each really waits for and who, the contradiction said in one line, the
// off-view tickets last, and the single gesture that unblocks. The role file tells the second to answer in that order.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ROLE_OF_SECOND } from "../../src/second/launch.ts";
import { contextOfBlockage } from "../../src/second/context-of-blockage.ts";

const QUESTION = "pourquoi on est bloqués ?";
const VUE = {
  banners: [
    { label: "STOPPED", waitsFor: "the station was stopped and nobody restarted it", waitsOn: "the chef" },
    { label: "FAULT #221", waitsFor: "the cook of #221 crashed on the same error twice", waitsOn: "the chef, who reads the fault" },
  ],
  rail: [
    {
      number: 221,
      title: "Espace: sync the board",
      displayed: "queued - ready, waits for a place in the kitchen",
      real: "cannot start: it depends on #1078, which is not on the rail and cannot be put in WAITING",
      waitsOn: "the manager, who puts #1078 back on the rail",
    },
  ],
  offRail: [{ number: 1078, title: "Espace: WAITING refuses the label" }],
};
const role = () => readFileSync(ROLE_OF_SECOND, "utf8");

test("the context shows both banners and card #221 with its displayed state", () => {
  const context = contextOfBlockage(QUESTION, VUE);
  assert.match(context, /STOPPED/);
  assert.match(context, /FAULT #221/);
  assert.match(context, /#221/);
  assert.match(context, /Espace: sync the board/);
  assert.match(context, /queued - ready, waits for a place in the kitchen/);
});

test("first mention of #221, its title, STOPPED and FAULT #221 precedes the first mention of #1078", () => {
  const context = contextOfBlockage(QUESTION, VUE);
  const first1078 = context.indexOf("#1078");
  for (const motive of ["#221", "Espace: sync the board", "STOPPED", "FAULT #221"]) {
    const rank = context.indexOf(motive);
    assert.ok(rank >= 0, `${motive} is in the context`);
    assert.ok(first1078 < 0 || rank < first1078, `${motive} comes before #1078`);
  }
  // the role tells the second to answer in that order
  assert.match(role(), /why are we blocked|what is happening/i);
  assert.match(role(), /(project view|banners?)[^\n]*(first|before)/i);
});

test("for #221 and each banner the context gives what it really waits for and who it waits on", () => {
  const context = contextOfBlockage(QUESTION, VUE);
  for (const banner of VUE.banners) {
    assert.ok(context.includes(banner.waitsFor), `says what ${banner.label} waits for`);
    assert.ok(context.includes(banner.waitsOn), `says who ${banner.label} waits on`);
  }
  assert.ok(context.includes(VUE.rail[0]!.real), "says what #221 really waits for");
  assert.ok(context.includes(VUE.rail[0]!.waitsOn), "says who #221 waits on");
  assert.match(role(), /plain words[^\n]*(waits? (for|on)|who)/i);
});

test("the contradiction is said in one line, then the true state follows", () => {
  const lines = contextOfBlockage(QUESTION, VUE).split("\n");
  const rank = lines.findIndex((l) => /#221/.test(l) && /ready/.test(l) && /(contradict|not actually|but)/i.test(l) && /cannot start|unable to start/i.test(l));
  assert.ok(rank >= 0, "one line says #221 is shown ready but cannot start");
  assert.ok(lines.slice(rank + 1).some((l) => l.includes(VUE.rail[0]!.real)), "the true state follows");
  assert.match(role(), /displayed state[^\n]*(contradict|differs)[^\n]*one line/i);
});

test("#1078 is absent or comes after every view item", () => {
  const context = contextOfBlockage(QUESTION, VUE);
  const rank = context.indexOf("#1078");
  if (rank >= 0) {
    for (const motive of ["STOPPED", "FAULT #221", "queued - ready, waits for a place in the kitchen"]) {
      assert.ok(context.indexOf(motive) >= 0 && context.indexOf(motive) < rank, `${motive} comes before #1078`);
    }
  }
  // with nothing off the rail that matters, none is invented
  assert.ok(!contextOfBlockage(QUESTION, { ...VUE, offRail: [], rail: [{ ...VUE.rail[0]!, real: "cannot start", waitsOn: "the manager" }] }).includes("#1078"));
  assert.match(role(), /not on the (project )?view[^\n]*(after|only)/i);
});

test("the second ends with the single unblocking gesture and who makes it, or says there is none", () => {
  assert.match(role(), /end[^\n]*(single|one) gesture[^\n]*who/i);
  assert.match(role(), /no gesture[^\n]*(say so|never invent)/i);
  // without a known gesture the context says so instead of inventing one
  assert.match(contextOfBlockage(QUESTION, { ...VUE, gesture: undefined }), /no gesture/i);
  // with one, it is given once, with its maker
  const withIt = contextOfBlockage(QUESTION, { ...VUE, gesture: { what: "put #1078 back on the rail", by: "the manager" } });
  assert.match(withIt, /put #1078 back on the rail/);
  assert.match(withIt, /the manager/);
});
