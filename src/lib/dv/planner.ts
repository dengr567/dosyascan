/** «Данные → маршрут», экспорт в GPX/CSV (порт src/lib/planner.js). */
import { estimateMinutes, osrmMatrix, roadKm } from "./geo";
import { routableOrders, toStops } from "./model";
import { buildLegs, planRoute, type PlanResult } from "./route";
import type { DistanceFn, LatLon, Order, Stop } from "./types";

export type DistanceMode = "haversine" | "osrm";

export interface BuiltRoute {
  plan: PlanResult;
  stops: (Stop & { n: number; legKm: number })[];
  totalKm: number;
  minutes: number;
  distanceMode: DistanceMode;
  warnings: string[];
  start: LatLon | null;
  end: LatLon | null;
  skippedNoCoords: number;
}

export async function buildDayRoute(
  orders: Order[],
  {
    start = null,
    end = null,
    mode = "haversine",
    fetchText,
  }: {
    start?: LatLon | null;
    end?: LatLon | null;
    mode?: DistanceMode;
    fetchText?: (url: string) => Promise<{ status: number; text: string }>;
  } = {}
): Promise<BuiltRoute> {
  const active = routableOrders(orders);
  const stops = toStops(active);
  const warnings: string[] = [];
  const skippedNoCoords = active.reduce((a, o) => a + o.points.filter((p) => !p.hasCoordinates).length, 0);
  if (skippedNoCoords) warnings.push(`${skippedNoCoords} точ. без координат пропущено.`);

  let distanceFn: DistanceFn = roadKm;
  let usedMode: DistanceMode = "haversine";

  if (mode === "osrm" && fetchText && stops.length > 1) {
    const nodes: LatLon[] = [...(start ? [start] : []), ...stops, ...(end ? [end] : [])];
    const matrix = await osrmMatrix(nodes, fetchText);
    if (matrix) {
      const index = new Map<LatLon, number>();
      nodes.forEach((n, i) => index.set(n, i));
      distanceFn = (a, b) => {
        const i = a ? index.get(a) : undefined;
        const j = b ? index.get(b) : undefined;
        if (i === undefined || j === undefined) return roadKm(a, b);
        return matrix[i][j];
      };
      usedMode = "osrm";
    } else {
      warnings.push("OSRM недоступен — расстояния посчитаны по прямой (×1.3).");
    }
  }

  const plan = planRoute(stops, { start, end, distanceFn });
  warnings.push(...plan.warnings);
  const legs = buildLegs(plan.ordered, { start, distanceFn });
  const withLegs = plan.ordered.map((s, i) => ({ ...s, n: i + 1, legKm: legs[i]?.km ?? 0 }));
  return {
    plan,
    stops: withLegs,
    totalKm: plan.costKm,
    minutes: estimateMinutes(plan.costKm, plan.ordered.length),
    distanceMode: usedMode,
    warnings,
    start,
    end,
    skippedNoCoords,
  };
}

const esc = (s: string) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function toGpx(r: BuiltRoute, name = "Маршрут на день"): string {
  const wpts = r.stops
    .map(
      (s) =>
        `  <wpt lat="${s.lat}" lon="${s.lon}"><name>${s.n}. ${s.role === "pickup" ? "Забор" : "Доставка"} #${esc(
          s.orderId
        )}</name><desc>${esc(s.address)}</desc></wpt>`
    )
    .join("\n");
  const pts: LatLon[] = [...(r.start ? [r.start] : []), ...r.stops, ...(r.end ? [r.end] : [])];
  const trk = pts.map((p) => `      <trkpt lat="${p.lat}" lon="${p.lon}"/>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Dostavello" xmlns="http://www.topografix.com/GPX/1/1">
${wpts}
  <trk><name>${esc(name)}</name><trkseg>
${trk}
  </trkseg></trk>
</gpx>
`;
}

export function toCsv(r: BuiltRoute): string {
  const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const head = ["№", "Тип", "Заказ", "Адрес", "Телефон", "Широта", "Долгота", "Перегон, км"].map(q).join(";");
  const rows = r.stops.map((s) =>
    [s.n, s.role === "pickup" ? "Забор" : "Доставка", s.orderId, s.address, s.phone, s.lat, s.lon, s.legKm.toFixed(2)]
      .map(q)
      .join(";")
  );
  return "\uFEFF" + [head, ...rows].join("\r\n");
}
