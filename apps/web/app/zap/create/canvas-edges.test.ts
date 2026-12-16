import { expect, it } from "vitest";
import { connectorPath, connectorPoints } from "./canvas-edges";
const layout = (i: number) => ({
  x: 40 + (i % 5) * 300,
  y: 80 + Math.floor(i / 5) * 180,
});
it("routes a wrapped row through the gutter without crossing cards or leaving the canvas", () => {
  const points = Array.from({ length: 26 }, (_, i) => layout(i));
  for (let i = 0; i < points.length - 1; i++) {
    const path = connectorPoints(points, i);
    expect(path[0]).toEqual({ x: points[i]!.x + 220, y: points[i]!.y + 52 });
    expect(path.at(-1)).toEqual({
      x: points[i + 1]!.x,
      y: points[i + 1]!.y + 52,
    });
    for (let j = 1; j < path.length; j++) {
      const a = path[j - 1]!,
        b = path[j]!;
      expect(a.x === b.x || a.y === b.y).toBe(true);
      expect(Math.min(a.x, b.x)).toBeGreaterThanOrEqual(0);
      for (let k = 0; k < points.length; k++) {
        if (k === i || k === i + 1) continue;
        const p = points[k]!;
        const crosses =
          a.y === b.y
            ? a.y > p.y &&
              a.y < p.y + 104 &&
              Math.max(a.x, b.x) > p.x &&
              Math.min(a.x, b.x) < p.x + 220
            : a.x > p.x &&
              a.x < p.x + 220 &&
              Math.max(a.y, b.y) > p.y &&
              Math.min(a.y, b.y) < p.y + 104;
        expect(crosses).toBe(false);
      }
    }
  }
});
it("keeps straight connections on the same row", () => {
  const path = connectorPoints([layout(0), layout(1)], 0);
  expect(path.every((p) => p.y === 132)).toBe(true);
});

it("restores a smooth curve between staggered forward nodes", () => {
  const path = connectorPath(
    [
      { x: 40, y: 80 },
      { x: 640, y: 420 },
    ],
    0,
  );
  expect(path).toContain(" C ");
  expect(path).not.toContain(" Q ");
  expect(path).toMatch(/^M 260 132/);
  expect(path).toMatch(/640 472$/);
});
it("rounds wrapped-row detours without the old sweeping Bezier", () => {
  const path = connectorPath(
    Array.from({ length: 9 }, (_, i) => layout(i)),
    4,
  );
  expect(path).toContain(" Q ");
  expect(path).not.toContain(" C ");
  expect(path).not.toMatch(/NaN|Infinity/);
});
