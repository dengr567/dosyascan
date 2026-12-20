/** Демо-провайдер: синтетический день курьера (порт src/providers/demo.js). */
import { normalizeOrder } from "./model";
import type { CourierItem, OrdersResult, Provider, WhoAmI } from "./types";

const BASE = { lat: 55.7558, lon: 37.6173 };

function jitter(seed: number, spread = 0.055) {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return (x - Math.floor(x) - 0.5) * spread;
}

function mkPoint(i: number, orderId: string, seq: number, address: string, seed: number, visited: string | null = null) {
  const lat = BASE.lat + jitter(seed) + (seq === 0 ? 0 : 0.01);
  const lon = BASE.lon + jitter(seed + 7.3) + (seq === 0 ? 0 : 0.012);
  return {
    point_id: `${orderId}-${seq}`,
    order_id: orderId,
    sequence: seq,
    address,
    latitude: Number(lat.toFixed(6)),
    longitude: Number(lon.toFixed(6)),
    phone: `91600000${String(i).padStart(2, "0")}`,
    status: visited ? "visited" : "pending",
    visited_datetime: visited,
  };
}

const SAMPLE: [string, string][] = [
  ["Склад, Москва, Нижняя Сыромятническая, 10", "Москва, Покровка, 27"],
  ["Москва, Арбат, 12", "Москва, Пречистенка, 30"],
  ["Москва, Тверская, 8", "Москва, Малая Бронная, 4"],
  ["Москва, Земляной Вал, 27", "Москва, Солянка, 13"],
  ["Москва, Большая Дмитровка, 20", "Москва, Петровка, 26"],
  ["Москва, Ленинский проспект, 30", "Москва, Гагаринский пер., 5"],
  ["Москва, Кутузовский проспект, 12", "Москва, Новый Арбат, 15"],
  ["Москва, Садовая-Кудринская, 8", "Москва, Красная Пресня, 24"],
];

export class DemoProvider implements Provider {
  readonly id = "demo" as const;
  private courierId = 4242;

  async whoami(): Promise<WhoAmI> {
    return {
      name: "Демо Курьер",
      phone: "9160000000",
      email: "demo@example.com",
      courierId: this.courierId,
      commissionPercent: 12,
    };
  }

  async listCouriers(): Promise<CourierItem[]> {
    return [{ courierId: this.courierId, fullName: "Демо Курьер", phone: "9160000000", statusName: "В работе" }];
  }

  async getOrders({ date }: { date: Date }): Promise<OrdersResult> {
    const now = new Date(date);
    const orders = SAMPLE.map(([pickup, drop], i) => {
      const id = String(100500 + i);
      // Первый заказ частично выполнен — его забор не попадёт в маршрут.
      const visited = i === 0 ? new Date(Date.now() - 90 * 60000).toISOString() : null;
      return normalizeOrder(
        {
          order_id: id,
          status: i === 0 ? "in_progress" : "assigned",
          points: [mkPoint(i * 2 + 1, id, 0, pickup, i + 1, visited), mkPoint(i * 2 + 2, id, 1, drop, i + 20)],
        },
        { source: this.id }
      );
    });
    void now;
    return {
      courierId: this.courierId,
      courier: { courier_id: this.courierId, full_name: "Демо Курьер" },
      orders,
      abandoned: [],
      cancelled: [
        normalizeOrder(
          {
            order_id: "100777",
            status: "cancelled",
            points: [
              mkPoint(99, "100777", 0, "Москва, отменённый забор", 3),
              mkPoint(98, "100777", 1, "Москва, отменённая доставка", 4),
            ],
          },
          { source: this.id }
        ),
      ],
    };
  }
}
