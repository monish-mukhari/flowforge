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
/** Use the original smooth curve for a clear forward connection. Round the
 * detour corners when a wrapped row or another card requires routing around it. */
export function connectorPath(points: CanvasPoint[], index: number) {
  const route = connectorPoints(points, index);
  const start = route[0]!,
    end = route.at(-1)!;
  if (route.length === 4 && end.x > start.x) {
    const middle = (start.x + end.x) / 2;
    return `M ${start.x} ${start.y} C ${middle} ${start.y}, ${middle} ${end.y}, ${end.x} ${end.y}`;
  }
  const distinct = route.filter(
    (point, i) =>
      !i || point.x !== route[i - 1]!.x || point.y !== route[i - 1]!.y,
  );
  let path = `M ${start.x} ${start.y}`;
  for (let i = 1; i < distinct.length - 1; i++) {
    const previous = distinct[i - 1]!,
      corner = distinct[i]!,
      next = distinct[i + 1]!;
    const before = Math.hypot(corner.x - previous.x, corner.y - previous.y);
    const after = Math.hypot(next.x - corner.x, next.y - corner.y);
    const radius = Math.min(20, before / 2, after / 2);
    const entry = {
      x: corner.x + ((previous.x - corner.x) * radius) / before,
      y: corner.y + ((previous.y - corner.y) * radius) / before,
    };
    const exit = {
      x: corner.x + ((next.x - corner.x) * radius) / after,
      y: corner.y + ((next.y - corner.y) * radius) / after,
    };
    path += ` L ${entry.x} ${entry.y} Q ${corner.x} ${corner.y}, ${exit.x} ${exit.y}`;
  }
  return path + ` L ${end.x} ${end.y}`;
}
