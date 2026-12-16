export type CanvasPoint = { x: number; y: number };
const width = 220,
  height = 104,
  clearance = 24;

/** Route between side ports using horizontal and vertical segments. Wrapped
 * rows use the free space between cards instead of a diagonal Bezier curve. */
export function connectorPoints(
  points: CanvasPoint[],
  index: number,
): CanvasPoint[] {
  const source = points[index]!,
    target = points[index + 1]!;
  const start = { x: source.x + width, y: source.y + 52 },
    end = { x: target.x, y: target.y + 52 };
  const middle = (start.x + end.x) / 2;
  const candidates: CanvasPoint[][] = [];
  if (end.x > start.x)
    candidates.push([
      start,
      { x: middle, y: start.y },
      { x: middle, y: end.y },
      end,
    ]);
  const rows = [
    ...new Set(points.flatMap((p) => [p.y - 52, p.y + height + clearance])),
  ];
  for (const y of rows)
    candidates.push([
      start,
      { x: start.x + clearance, y: start.y },
      { x: start.x + clearance, y },
      { x: end.x - clearance, y },
      { x: end.x - clearance, y: end.y },
      end,
    ]);
  function clear(path: CanvasPoint[]) {
    return path.slice(1).every((b, i) => {
      const a = path[i]!;
      if (a.x === b.x && a.y === b.y) return true;
      return points.every((node, n) => {
        if (
          (i === 0 && n === index) ||
          (i === path.length - 2 && n === index + 1)
        )
          return true;
        const left = node.x - 8,
          right = node.x + width + 8,
          top = node.y - 40 - 8,
          bottom = node.y + height + 8;
        return a.y === b.y
          ? a.y <= top ||
              a.y >= bottom ||
              Math.max(a.x, b.x) <= left ||
              Math.min(a.x, b.x) >= right
          : a.x <= left ||
              a.x >= right ||
              Math.max(a.y, b.y) <= top ||
              Math.min(a.y, b.y) >= bottom;
      });
    });
  }
  const length = (path: CanvasPoint[]) =>
    path
      .slice(1)
      .reduce(
        (sum, p, i) =>
          sum + Math.abs(p.x - path[i]!.x) + Math.abs(p.y - path[i]!.y),
        0,
      );
  const available = candidates
    .filter(clear)
    .sort((a, b) => length(a) - length(b));
  // Overlapping, manually placed cards may have no clear exit channel.
  return available[0] ?? candidates[0]!;
}
export function connectorPath(points: CanvasPoint[], index: number) {
  return connectorPoints(points, index)
    .map((p, i) => (i ? "L" : "M") + p.x + " " + p.y)
    .join(" ");
}
