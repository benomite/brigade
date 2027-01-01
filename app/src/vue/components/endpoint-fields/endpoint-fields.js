// @ts-check

import { buttonAction } from "../action-button/action-button.js";

/** @typedef {import("../element/element.js").Fabrique} Fabrique */
/** @typedef {import("../../../settings-of-the-station.ts").EndpointShown} EndpointShown */
/** @typedef {{ baseUrl: string, model: string, key: string }} EndpointDraft */
/** @typedef {{ baseUrl: string, model: string, key?: string }} EndpointGiven */

/**
 * @param {Fabrique} doc
 * @param {{ saved: EndpointShown | null, draft: EndpointDraft, busy: boolean }} state
 * @param {{ save: (endpoint: EndpointGiven) => void, typed: (draft: EndpointDraft) => void }} gestures
 */
export function endpointFields(doc, { saved, draft, busy }, { save, typed }) {
  const typing = { ...draft };
  /**
   * @param {keyof EndpointDraft} name
   * @param {string} hint
   */
  const input = (name, hint) => {
    const field = Object.assign(doc.createElement("input"), { type: name === "key" ? "password" : "text", ariaLabel: name === "baseUrl" ? "address" : name, placeholder: hint, value: draft[name], disabled: busy });
    field.addEventListener("input", () => {
      typing[name] = field.value;
      typed({ ...typing });
    });
    return field;
  };
  const [address, model, key] = [input("baseUrl", "https://…/v1"), input("model", "the model's name"), input("key", saved?.key === true ? "saved, not shown: empty keeps it" : "only if it needs one")];
  const given = () => {
    const secret = key.value.trim();
    save({ baseUrl: address.value.trim(), model: model.value.trim(), ...(secret === "" ? {} : { key: secret }) });
  };
  return [address, model, key, buttonAction(doc, "Try and save", given, { recommande: true })];
}
