/** Геометрия и расстояния (порт src/lib/geo.js). */
import type { DistanceFn, LatLon } from "./types";

const R_EARTH_KM = 6371.0088;
export const ROAD_FACTOR = 1.3;

const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Расстояние по прямой (гаверсинус), км. */
export function haversineKm(a: LatLon | null | undefined, b: LatLon | null | undefined): number {
  if (!a || !b || a.lat == null || b.lat == null) return Infinity;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Оценка дорожного расстояния: прямая × 1.3. */
export const roadKm: DistanceFn = (a, b) => {
  const d = haversineKm(a, b);
  return Number.isFinite(d) ? d * ROAD_FACTOR : d;
};

export function pathLengthKm(points: LatLon[], distanceFn: DistanceFn = roadKm): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const d = distanceFn(points[i - 1], points[i]);
    if (Number.isFinite(d)) total += d;
  }
  return total;
}

export function formatKm(km: number | null | undefined): string {
  if (km == null || !Number.isFinite(km)) return "—";
  return km < 1 ? `${Math.round(km * 1000)} м` : `${km.toFixed(1)} км`;
}

export function estimateMinutes(
  km: number,
  stopCount: number,
  { averageSpeedKmh = 18, serviceMinutesPerStop = 7 } = {}
): number {
  const travel = (km / Math.max(1, averageSpeedKmh)) * 60;
  return Math.round(travel + stopCount * serviceMinutesPerStop);
}

export function formatDuration(minutes: number | null | undefined): string {
  if (minutes == null || !Number.isFinite(minutes)) return "—";
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h ? `${h} ч ${m} мин` : `${m} мин`;
}

/**
 * Матрица дорожных расстояний через публичный OSRM.
 * При любой ошибке возвращает null — вызывающий код откатывается на haversine.
 */
export async function osrmMatrix(
  points: LatLon[],
  fetchFn: (url: string) => Promise<{ status: number; text: string }>
): Promise<number[][] | null> {
  if (points.length < 2 || points.length > 100) return null;
  const coords = points.map((p) => `${p.lon},${p.lat}`).join(";");
  const url = `https://router.project-osrm.org/table/v1/driving/${coords}?annotations=distance`;
  try {
    const res = await fetchFn(url);
    if (res.status !== 200) return null;
    const json = JSON.parse(res.text);
    if (json.code !== "Ok" || !json.distances) return null;
    return (json.distances as (number | null)[][]).map((row) =>
      row.map((v) => (v == null ? Infinity : v / 1000))
    );
  } catch {
    return null;
  }
}

/** Парсинг «55.75,37.61». */
export function parseLatLon(text: string): LatLon | null {
  const m = String(text || "")
    .trim()
    .match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}
