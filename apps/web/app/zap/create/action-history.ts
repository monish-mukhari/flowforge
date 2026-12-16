import type { DraftAction } from "./draft";
type Change =
  | { type: "reset" | "edit"; actions: DraftAction[] }
  | { type: "patch"; index: number; patch: Partial<DraftAction> }
  | { type: "undo" | "redo" };
type History = {
  past: DraftAction[][];
  present: DraftAction[];
  future: DraftAction[][];
};
export function actionHistory(state: History, change: Change): History {
  const { past, present, future } = state;
  switch (change.type) {
    case "reset":
      return { past: [], present: change.actions, future: [] };
    case "undo":
      return past.length
        ? {
            past: past.slice(0, -1),
            present: past.at(-1)!,
            future: [present, ...future],
          }
        : state;
    case "redo":
      return future.length
        ? {
            past: [...past, present],
            present: future[0]!,
            future: future.slice(1),
          }
        : state;
    default:
      return {
        past: [...past.slice(-39), present],
        present:
          change.type === "patch"
            ? present.map((a, i) =>
                i === change.index ? { ...a, ...change.patch } : a,
              )
            : change.actions,
        future: [],
      };
  }
}
