import { expect, it } from "vitest";
import { actionHistory } from "./action-history";
it("keeps action edits separate from executed actions and clears stale redo history", () => {
  const start = { past: [], present: [{ key: 1, metadata: {} }], future: [] };
  const edited = actionHistory(start, {
    type: "patch",
    index: 0,
    patch: { metadata: { text: "first" } },
  });
  const undo = actionHistory(edited, { type: "undo" });
  expect(undo.present).toEqual(start.present);
  expect(actionHistory(undo, { type: "redo" })).toEqual(edited);
  expect(
    actionHistory(undo, { type: "edit", actions: start.present }).future,
  ).toEqual([]);
  expect(
    actionHistory(edited, { type: "reset", actions: start.present }),
  ).toEqual(start);
});
