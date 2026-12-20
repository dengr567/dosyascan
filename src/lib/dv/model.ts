/** Нормализованная модель заказа (порт src/lib/model.js). */
import type { Order, Point, Stop } from "./types";

export const COURIER_STATUS_NAMES: Record<string, string> = {
  created: "Создан",
  offered: "Предложен",
  available: "Доступен",
  assigned: "Назначен",
  active: "В работе",
  in_progress: "В работе",
  pickup: "На заборе",
  delivery: "На доставке",
  done: "Выполнен",
  completed: "Выполнен",
  finished: "Выполнен",
  cancelled: "Отменён",
  canceled: "Отменён",
  abandoned: "Пропущен",
  postponed: "Отложен",
};

export function statusName(status: unknown): string {
  if (status == null) return "—";
  const key = String(status).toLowerCase();
  return COURIER_STATUS_NAMES[key] || String(status);
}

export function isTerminalStatus(status: unknown): boolean {
  const s = String(status ?? "").toLowerCase();
  return ["done", "completed", "finished", "cancelled", "canceled", "abandoned", "3", "10"].includes(s);
}

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function normalizeOrder(raw: any, { source = "unknown" } = {}): Order {
  const id = String(raw.order_id ?? raw.orderId ?? raw.id ?? "");
  const status = raw.status ?? null;
  const pointsRaw: any[] = raw.points || raw.addresses || [];

  const points: Point[] = pointsRaw.map((p, i) => {
    const lat = num(p.latitude ?? p.lat ?? p.point_latitude);
    const lon = num(p.longitude ?? p.lon ?? p.lng ?? p.point_longitude);
    const visitedAt = p.visited_datetime ?? p.visitedAt ?? p.visited ?? null;
    return {
      id: String(p.point_id ?? p.pointId ?? `${id}-${i}`),
      orderId: id,
      seq: Number.isFinite(Number(p.sequence)) ? Number(p.sequence) : i,
      role: i === 0 ? "pickup" : "delivery",
      lat,
      lon,
      hasCoordinates: lat != null && lon != null,
      address: p.address ?? p.point_address ?? "",
      phone: p.phone ?? p.contact_phone ?? "",
      note: p.note ?? p.comment ?? "",
      status: p.status ?? null,
      visitedAt: visitedAt || null,
      isVisited: Boolean(visitedAt),
    };
  });

  return {
    id,
    source,
    status,
    statusName: raw.status_name ?? raw.statusName ?? statusName(status),
    created: raw.created ?? raw.created_datetime ?? raw.order_created_datetime ?? null,
    cost: raw.cost ?? null,
    points,
  };
}

/** Незакрытые заказы, у которых есть координаты. */
export function routableOrders(orders: Order[]): Order[] {
  return orders.filter((o) => !isTerminalStatus(o.status) && o.points.some((p) => p.hasCoordinates));
}

/** Плоский список остановок из набора заказов. */
export function toStops(orders: Order[], { includeVisited = false } = {}): Stop[] {
  const visitedPickups = new Set<string>();
  const ordersWithPickup = new Set<string>();
  for (const o of orders) {
    for (const p of o.points) {
      if (p.role !== "pickup") continue;
      ordersWithPickup.add(o.id);
      if (p.isVisited) visitedPickups.add(o.id);
    }
  }

  const stops: Stop[] = [];
  for (const o of orders) {
    for (const p of o.points) {
      if (!p.hasCoordinates || p.lat == null || p.lon == null) continue;
      if (!includeVisited && p.isVisited) continue;
      stops.push({
        key: `${p.orderId}:${p.id}`,
        orderId: p.orderId,
        pointId: p.id,
        role: p.role,
        lat: p.lat,
        lon: p.lon,
        address: p.address,
        phone: p.phone,
        isVisited: p.isVisited,
        visitedAt: p.visitedAt,
        pickupDone: p.role === "delivery" && visitedPickups.has(o.id),
        pickupPresent: ordersWithPickup.has(p.orderId),
      });
    }
  }
  return stops;
}
