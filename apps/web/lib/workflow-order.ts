export function reorderItem<T>(items: readonly T[], from: number, to: number) {
  if (
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= items.length ||
    to >= items.length
  )
    return [...items];
  const next = [...items];
  const [moved] = next.splice(from, 1);
  if (moved !== undefined) next.splice(to, 0, moved);
  return next;
}

// The worker stores zero-based positions. Resolve them against the old draft
// before changing the order, so a mapping keeps pointing at the same action.
export function remapSteps<
  T extends { key: number; metadata: Record<string, string> },
>(before: T[], after: T[]): T[] | null {
  const positions = new Map(after.map((item, i) => [item.key, i]));
  let invalid = false;
  const result = after.map((action, index) => {
    const metadata = { ...action.metadata };
    for (const [key, value] of Object.entries(action.metadata)) {
      if (typeof value !== "string") continue;
      metadata[key] = value.replace(
        /\{steps\.(0|[1-9]\d*)((?:\.[\w-]+)*)\}/g,
        (token, position: string, suffix: string) => {
          const source = before[Number(position)];
          if (!source) return token;
          const next = positions.get(source.key);
          if (next === undefined || next >= index) {
            invalid = true;
            return token;
          }
          return "{steps." + next + suffix + "}";
        },
      );
    }
    return { ...action, metadata };
  });
  return invalid ? null : result;
}

export function insertItem<T>(items: readonly T[], index: number, item: T) {
  const next = [...items];
  next.splice(Math.max(0, Math.min(index, next.length)), 0, item);
  return next;
}
