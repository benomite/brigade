// L'ouverture d'un projet (vue/open-project.js).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { holdTheOpeningOfProject } from "../src/vue/open-project.js";

const rig = (terminals: { id: number; genre: string }[] = [], refus?: string) => {
  const calls: string[] = [];
  let current: unknown;
  const project = { nom: "alpha", ...(refus === undefined ? {} : { refus }) } as never;
  const open = holdTheOpeningOfProject({
    pont: { regarder: (name: string, request: number) => calls.push(`watch ${name} ${request}`), espace: async () => terminals } as never,
    enter: (one) => ((current = one), calls.push("enter")),
    current: () => current as never,
    nextRequest: () => 7,
    mark: () => calls.push("mark"),
    draw: () => calls.push("draw"),
    show: () => calls.push("show"),
    settings: { open: () => calls.push("settings") },
    servedOnes: { lire: () => calls.push("served") },
    receive: (terminal) => calls.push(`receive ${terminal.id}`),
    rightOf: () => undefined,
    focus: (id) => calls.push(`focus ${id}`),
  });
  return { open, calls, project, leave: () => (current = undefined) };
};

describe("opening a project", () => {
  it("draws its space at once, watches it, receives its terminals, and gives the keyboard to the second", async () => {
    const { open, calls, project } = rig([{ id: 1, genre: "shell" }, { id: 2, genre: "second" }]);
    await open(project);
    assert.deepEqual(calls, ["enter", "mark", "draw", "settings", "served", "watch alpha 7", "receive 1", "receive 2", "focus 2", "show"]);
  });

  it("opens no terminal for a project the file refuses", async () => {
    const { open, calls, project } = rig([{ id: 1, genre: "second" }], "unreadable");
    await open(project);
    assert.equal(calls.at(-1), "show");
    assert.ok(!calls.some((call) => call.startsWith("receive")));
  });

  it("gives nothing the keyboard when the chef went elsewhere meanwhile", async () => {
    const { open, calls, project, leave } = rig([{ id: 2, genre: "second" }]);
    const pending = open(project);
    leave();
    await pending;
    assert.ok(!calls.some((call) => call.startsWith("focus")));
    assert.notEqual(calls.at(-1), "show");
  });
});
