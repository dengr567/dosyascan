/**
 * Построение маршрута на день (порт src/lib/route.js).
 *
 *  - до 16 остановок  → точное решение (Хелд—Карп с предшествованием);
 *  - больше           → жадный «ближайший доступный» + улучшение relocate.
 * Ограничение: забор заказа раньше его доставки.
 */
import { pathLengthKm, roadKm } from "./geo";
import type { DistanceFn, LatLon, Stop } from "./types";

export const EXACT_LIMIT = 16;

interface Opts {
  start?: LatLon | null;
  end?: LatLon | null;
  distanceFn?: DistanceFn;
}

export interface PlanResult {
  ordered: Stop[];
  costKm: number;
  exact: boolean;
  method: "empty" | "held-karp" | "greedy+relocate";
  warnings: string[];
}

function pickupIndexMap(stops: Stop[]) {
  const m = new Map<string, number>();
  stops.forEach((s, i) => {
    if (s.role === "pickup") m.set(s.orderId, i);
  });
  return m;
}

export function validPrecedence(ordered: Stop[]): boolean {
  const picks = pickupIndexMap(ordered);
  for (let i = 0; i < ordered.length; i++) {
    const s = ordered[i];
    if (s.role !== "delivery") continue;
    const pi = picks.get(s.orderId);
    if (pi === undefined) continue; // забора нет в выборке — не блокируем
    if (pi > i) return false;
  }
  return true;
}

export function greedyRoute(stops: Stop[], { start = null, distanceFn = roadKm }: Opts = {}): Stop[] {
  const remaining = stops.slice();
  const ordered: Stop[] = [];
  const pickupsDone = new Set<string>();
  let current: LatLon | null = start;

  while (remaining.length) {
    const available = remaining.filter((s) => s.role === "pickup" || pickupsDone.has(s.orderId));
    const pool = available.length ? available : remaining;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < pool.length; i++) {
      const d = current ? distanceFn(current, pool[i]) : 0;
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    const chosen = pool[bestIdx];
    remaining.splice(remaining.indexOf(chosen), 1);
    ordered.push(chosen);
    if (chosen.role === "pickup") pickupsDone.add(chosen.orderId);
    current = chosen;
  }
  return ordered;
}

export function routeCost(ordered: Stop[], { start = null, end = null, distanceFn = roadKm }: Opts = {}): number {
  const seq: LatLon[] = [];
  if (start) seq.push(start);
  seq.push(...ordered);
  if (end) seq.push(end);
  return pathLengthKm(seq, distanceFn);
}

export function improveByRelocate(
  ordered: Stop[],
  { start = null, end = null, distanceFn = roadKm, passes = 50 }: Opts & { passes?: number } = {}
) {
  let best = ordered.slice();
  let bestCost = routeCost(best, { start, end, distanceFn });
  for (let pass = 0; pass < passes; pass++) {
    let improved = false;
    for (let i = 0; i < best.length; i++) {
      for (let j = 0; j < best.length; j++) {
        if (i === j) continue;
        const candidate = best.slice();
        const [moved] = candidate.splice(i, 1);
        candidate.splice(j, 0, moved);
        if (!validPrecedence(candidate)) continue;
        const cost = routeCost(candidate, { start, end, distanceFn });
        if (cost + 1e-9 < bestCost) {
          best = candidate;
          bestCost = cost;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }
  return { ordered: best, cost: bestCost };
}

export function exactRoute(
  stops: Stop[],
  { start = null, end = null, distanceFn = roadKm }: Opts = {}
): { ordered: Stop[]; cost: number; exact: true } | null {
  const n = stops.length;
  if (n === 0) return { ordered: [], cost: 0, exact: true };
  if (n > EXACT_LIMIT) return null;

  const pickupBit = new Map<string, number>();
  for (let i = 0; i < n; i++) if (stops[i].role === "pickup") pickupBit.set(stops[i].orderId, i);

  const size = 1 << n;
  const dp = new Float64Array(size * n).fill(Infinity);
  const parent = new Int32Array(size * n).fill(-1);
  const fromStart = stops.map((s) => (start ? distanceFn(start, s) : 0));

  const allowed = (mask: number, i: number) => {
    const s = stops[i];
    if (s.role === "pickup") return true;
    const pb = pickupBit.get(s.orderId);
    if (pb === undefined) return true;
    return (mask & (1 << pb)) !== 0;
  };

  // Матрица расстояний считается один раз.
  const dist: number[][] = stops.map((a) => stops.map((b) => distanceFn(a, b)));

  for (let i = 0; i < n; i++) {
    if (!allowed(0, i)) continue;
    dp[(1 << i) * n + i] = fromStart[i];
  }

  for (let mask = 1; mask < size; mask++) {
    for (let last = 0; last < n; last++) {
      const cur = dp[mask * n + last];
      if (!Number.isFinite(cur)) continue;
      for (let next = 0; next < n; next++) {
        if (mask & (1 << next)) continue;
        const nextMask = mask | (1 << next);
        if (!allowed(nextMask, next)) continue;
        const cand = cur + dist[last][next];
        const idx = nextMask * n + next;
        if (cand < dp[idx]) {
          dp[idx] = cand;
          parent[idx] = last;
        }
      }
    }
  }

  const full = size - 1;
  let bestLast = -1;
  let bestCost = Infinity;
  for (let last = 0; last < n; last++) {
    let c = dp[full * n + last];
    if (!Number.isFinite(c)) continue;
    if (end) c += distanceFn(stops[last], end);
    if (c < bestCost) {
      bestCost = c;
      bestLast = last;
    }
  }
  if (bestLast < 0) return null;

  const ordered: Stop[] = [];
  let mask = full;
  let cur = bestLast;
  while (cur !== -1) {
    ordered.push(stops[cur]);
    const prev = parent[mask * n + cur];
    mask ^= 1 << cur;
    cur = prev;
  }
  ordered.reverse();
  return { ordered, cost: bestCost, exact: true };
}

export function planRoute(stops: Stop[], opts: Opts & { forceHeuristic?: boolean } = {}): PlanResult {
  const { start = null, end = null, distanceFn = roadKm, forceHeuristic = false } = opts;
  const warnings: string[] = [];

  if (!stops.length) {
    return { ordered: [], costKm: 0, exact: true, method: "empty", warnings: ["Нет остановок для маршрута."] };
  }

  const orphans = stops.filter((s) => s.role === "delivery" && s.pickupPresent === false);
  if (orphans.length) {
    warnings.push(
      `У ${new Set(orphans.map((s) => s.orderId)).size} заказ(ов) нет точки забора в выборке — порядок для них не гарантирован.`
    );
  }

  if (!forceHeuristic && stops.length <= EXACT_LIMIT) {
    const exact = exactRoute(stops, { start, end, distanceFn });
    if (exact) {
      return { ordered: exact.ordered, costKm: exact.cost, exact: true, method: "held-karp", warnings };
    }
    warnings.push("Точное решение невозможно из-за ограничений предшествования — применён эвристический метод.");
  } else if (stops.length > EXACT_LIMIT) {
    warnings.push(`Остановок ${stops.length} — больше ${EXACT_LIMIT}, применён эвристический метод.`);
  }

  const greedy = greedyRoute(stops, { start, end, distanceFn });
  const improved = improveByRelocate(greedy, { start, end, distanceFn });
  return { ordered: improved.ordered, costKm: improved.cost, exact: false, method: "greedy+relocate", warnings };
}

export function buildLegs(ordered: Stop[], { start = null, distanceFn = roadKm }: Opts = {}) {
  const seq: LatLon[] = start ? [start, ...ordered] : [...ordered];
  const legs: { km: number }[] = [];
  for (let i = 1; i < seq.length; i++) legs.push({ km: distanceFn(seq[i - 1], seq[i]) });
  return legs;
}
