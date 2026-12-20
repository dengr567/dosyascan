export type LatLon = { lat: number; lon: number };

export type Role = "pickup" | "delivery";

export interface Point {
  id: string;
  orderId: string;
  seq: number;
  role: Role;
  lat: number | null;
  lon: number | null;
  hasCoordinates: boolean;
  address: string;
  phone: string;
  note: string;
  status: string | null;
  visitedAt: string | null;
  isVisited: boolean;
}

export interface Order {
  id: string;
  source: string;
  status: string | null;
  statusName: string;
  created: string | null;
  cost: string | number | null;
  points: Point[];
}

export interface Stop {
  key: string;
  orderId: string;
  pointId: string;
  role: Role;
  lat: number;
  lon: number;
  address: string;
  phone: string;
  isVisited: boolean;
  visitedAt: string | null;
  pickupDone: boolean;
  pickupPresent: boolean;
}

export type DistanceFn = (a: LatLon | null | undefined, b: LatLon | null | undefined) => number;

export interface CourierItem {
  courierId: number;
  fullName: string;
  phone: string;
  statusName: string;
}

export interface OrdersResult {
  courierId: number | null;
  courier: Record<string, unknown> | null;
  orders: Order[];
  abandoned: Order[];
  cancelled: Order[];
}

export interface WhoAmI {
  name: string;
  phone: string;
  email: string;
  courierId: number | null;
  commissionPercent: number | null;
}

/** Общий интерфейс источников данных (демо / партнёрский кабинет). */
export interface Provider {
  id: "demo" | "partner-cabinet";
  whoami(): Promise<WhoAmI>;
  listCouriers(): Promise<CourierItem[]>;
  getOrders(opts: { courierId?: number | null; date: Date }): Promise<OrdersResult>;
}
