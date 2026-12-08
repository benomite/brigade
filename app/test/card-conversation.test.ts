// The conversation of each card, its draft and its refusals (vue/card-conversation.js).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { conversationsOfCards } from "../src/vue/card-conversation.js";

const project = { nom: "p" } as never;

const make = (bridge: Record<string, unknown>, open = true) => {
  let render = 0;
  let subscribed: ((name: string, ticket: number, conversation: unknown) => void) | undefined;
  const talks = conversationsOfCards({
    brigade: { surConversationDeCarte: (listen: typeof subscribed) => (subscribed = listen), ...bridge },
    isOpen: () => open,
    isOpenByName: (name, ticket) => open && name === "p" && ticket === 1,
    render: () => void render++,
  });
  return { talks, renders: () => render, push: (name: string, ticket: number, conversation: unknown) => subscribed?.(name, ticket, conversation) };
};

describe("card conversation", () => {
  it("reads a conversation into the map and redraws the open sheet", async () => {
    const { talks, renders } = make({ lireConversationDeCarte: async () => ({ tours: [] }) });
    await talks.read(project, 1);
    assert.deepEqual(talks.conversations.get("p#1"), { tours: [] } as never);
    assert.equal(renders(), 1);
  });
  it("keeps the reason a read failed, and does not redraw a sheet that is not open", async () => {
    const { talks, renders } = make({ lireConversationDeCarte: async () => Promise.reject(new Error("no bridge")) }, false);
    await talks.read(project, 1);
    assert.equal(talks.refusals.get("p#1"), "no bridge");
    assert.equal(renders(), 0);
  });
  it("a send clears the old refusal, then keeps the one the main process gives, or the error thrown", async () => {
    const answers: unknown[] = [{ refus: "busy" }, undefined, new Error("lost")];
    const { talks } = make({ envoyerALaCarte: async () => { const next = answers.shift(); if (next instanceof Error) throw next; return next; } });
    await talks.send(project, 1, "hi");
    assert.equal(talks.refusals.get("p#1"), "busy");
    await talks.send(project, 1, "hi");
    assert.equal(talks.refusals.has("p#1"), false);
    await talks.send(project, 1, "hi");
    assert.equal(talks.refusals.get("p#1"), "lost");
  });
  it("a conversation pushed by the main process is kept, and redrawn only for the open card", () => {
    const { talks, renders, push } = make({});
    push("p", 2, { a: 1 });
    assert.equal(renders(), 0);
    push("p", 1, { a: 2 });
    assert.equal(renders(), 1);
    assert.deepEqual(talks.conversations.get("p#2"), { a: 1 } as never);
  });
});
