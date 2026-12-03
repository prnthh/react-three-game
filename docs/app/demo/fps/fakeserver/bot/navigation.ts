import { physics } from "../../shared/world";
import { blocked, type Actor } from "../match";

/** Sweep the bot footprint, not just its center ray, across the ground plane. */
export function walkableSegment(x: number, z: number, tx: number, tz: number) {
  return physics.walkable([x, 0, z], [tx, 0, tz]);
}

/** Skip grid corners only when the entire footprint can reach the next waypoint. */
export function followRoute(a: Pick<Actor, "x" | "z">, route: [number, number][]) {
  let skip = 0;
  for (let i = 1; i < route.length; i++) {
    const next = route[i];
    if (!walkableSegment(a.x, a.z, next[0], next[1])) break;
    skip = i;
  }
  if (skip) route.splice(0, skip);
  const p = route[0];
  if (route.length === 1 && p && Math.hypot(p[0] - a.x, p[1] - a.z) < 0.15)
    route.length = 0;
  return route[0];
}

// Two-metre cells inside the rooftop parapets.
const GRID = 42,
  ROWS = 24;
const cellX = (index: number) => (index % GRID) * 2 - GRID + 1;
const cellZ = (index: number) => Math.floor(index / GRID) * 2 - ROWS + 1;
const cell = (x: number, z: number) =>
  [
    Math.max(0, Math.min(GRID - 1, Math.floor((x + GRID) / 2))),
    Math.max(0, Math.min(ROWS - 1, Math.floor((z + ROWS) / 2))),
  ] as const;
const nav = Array.from(
  { length: GRID * ROWS },
  (_, i) => !blocked(cellX(i), cellZ(i), 0.5),
);
export function routeTo(
  x: number,
  z: number,
  tx: number,
  tz: number,
  path: [number, number][] = [],
): [number, number][] {
  path.length = 0;
  const nearest = (px: number, pz: number) => {
    const [cx, cz] = cell(px, pz);
    const index = cz * GRID + cx;
    if (nav[index]) return index;
    let best = index,
      distance = Infinity;
    nav.forEach((walkable, i) => {
      if (!walkable) return;
      const d =
        (cellX(i) - px) ** 2 +
        (cellZ(i) - pz) ** 2;
      if (d < distance) {
        distance = d;
        best = i;
      }
    });
    return best;
  };
  const start = nearest(x, z),
    goal = nearest(tx, tz),
    prev = new Int16Array(nav.length).fill(-1),
    queue = [start];
  prev[start] = start;
  for (let i = 0; i < queue.length && prev[goal] < 0; i++) {
    const n = queue[i];
    for (const d of [-1, 1, -GRID, GRID]) {
      const k = n + d;
      if (
        k < 0 ||
        k >= nav.length ||
        Math.abs((k % GRID) - (n % GRID)) > 1 ||
        !nav[k] ||
        blocked(
          (cellX(n) + cellX(k)) / 2,
          (cellZ(n) + cellZ(k)) / 2,
          0.5,
        ) ||
        prev[k] >= 0
      )
        continue;
      prev[k] = n;
      queue.push(k);
    }
  }
  if (prev[goal] < 0) return path;
  for (let n = goal; n !== start; n = prev[n])
    path.push([cellX(n), cellZ(n)]);
  path.reverse();
  const goalX = cellX(goal), goalZ = cellZ(goal);
  // Replanning inside the goal cell must not erase the final approach.
  if (walkableSegment(goalX, goalZ, tx, tz)) {
    if (!path.length || goalX !== tx || goalZ !== tz) path.push([tx, tz]);
  } else if (!path.length && Math.hypot(x - goalX, z - goalZ) > 0.15) {
    path.push([goalX, goalZ]);
  }
  // A path starts at a cell center; an actor may be offset toward a crate corner.
  if (path[0] && !walkableSegment(x, z, path[0][0], path[0][1]))
    path.unshift([cellX(start), cellZ(start)]);
  return path;
}
