/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Провайдер «курьерско-партнёрский кабинет» partner.dostavista.ru
 * (порт src/providers/partnerCabinet.js, только чтение).
 */
import { ApiClient, ApiError, type ClientState } from "./http";
import { normalizeOrder, statusName } from "./model";
import type { CourierItem, OrdersResult, Provider, WhoAmI } from "./types";

export const BASE_URL = "https://partner.dostavista.ru";

const EP = {
  login: "/partner/login",
  logout: "/partner/logout",
  profile: "/partner/courier-partner-profile",
  couriers: "/partner/couriers",
  courierInfo: "/partner/courier-info",
};

function pad(n: number, l = 2) {
  return String(Math.abs(n)).padStart(l, "0");
}

/** Локальное время со смещением: 2026-11-09T00:00:00+03:00 */
export function isoWithTz(x: Date): string {
  const off = -x.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  return (
    `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}` +
    `T${pad(x.getHours())}:${pad(x.getMinutes())}:${pad(x.getSeconds())}` +
    `${sign}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`
  );
}

export function dayRange(date: Date) {
  const from = new Date(date);
  from.setHours(0, 0, 0, 0);
  const to = new Date(date);
  to.setHours(23, 59, 59, 0);
  return { from, to };
}

export class PartnerCabinetProvider implements Provider {
  readonly id = "partner-cabinet" as const;
  client: ApiClient;
  authenticated = false;
  private profile: any = null;
  private selfCourierId: number | null = null;

  constructor(state?: Partial<ClientState>) {
    this.client = new ApiClient(BASE_URL, state);
  }

  state(): ClientState {
    return this.client.state();
  }

  /** Вход по логину/паролю. */
  async login(email: string, password: string) {
    if (!email || !password) throw new ApiError(["missing_credentials"], "login");
    // Новая анонимная сессия + свежий CSRF.
    this.client = new ApiClient(BASE_URL);
    await this.client.ensureCsrf();
    await this.client.query(EP.login, { email, password });
    this.authenticated = true;
    this.profile = null;
    this.selfCourierId = null;
  }

  /** Вход по готовой cookie p_session (если на входе капча). */
  async loginWithSession(session: string) {
    this.client = new ApiClient(BASE_URL, { cookies: { p_session: session.trim() } });
    this.authenticated = false;
    this.profile = null;
    this.selfCourierId = null;
    await this.verify();
  }

  /** Анонимная cookie выдаётся сервером ещё до входа — поэтому проверяем делом. */
  async verify() {
    const p = await this.client.query(EP.profile, {}, "GET");
    this.profile = p;
    this.authenticated = true;
    return p;
  }

  async logout() {
    try {
      await this.client.query(EP.logout, {});
    } catch {
      /* не критично */
    }
    this.authenticated = false;
  }

  private async getProfile() {
    if (this.profile) return this.profile;
    return this.verify();
  }

  async whoami(): Promise<WhoAmI> {
    const profile = await this.getProfile();
    const partner = profile.courierPartner || profile.courier_partner || {};
    let courierId: number | null = null;
    try {
      courierId = await this.resolveSelfCourierId();
    } catch {
      /* не критично */
    }
    return {
      name: partner.fullName || partner.full_name || partner.name || "",
      phone: partner.phone || "",
      email: partner.email || "",
      courierId,
      commissionPercent: profile.courier_partner_tariff?.commission_percent ?? null,
    };
  }

  async resolveSelfCourierId(): Promise<number | null> {
    if (this.selfCourierId) return this.selfCourierId;
    const p = await this.getProfile();
    const partner = p.courierPartner || p.courier_partner || {};
    const direct = partner.courierId ?? partner.courier_id ?? p.courierId ?? p.courier_id ?? null;
    if (direct) {
      this.selfCourierId = Number(direct);
      return this.selfCourierId;
    }
    const list = await this.listCouriers();
    const phone = partner.phone || partner.courierPhone || null;
    if (phone) {
      const norm = String(phone).replace(/\D/g, "").slice(-10);
      const hit = list.find((c) => String(c.phone || "").replace(/\D/g, "").endsWith(norm));
      if (hit) {
        this.selfCourierId = hit.courierId;
        return hit.courierId;
      }
    }
    if (list.length === 1) {
      this.selfCourierId = list[0].courierId;
      return list[0].courierId;
    }
    return null;
  }

  async listCouriers(): Promise<CourierItem[]> {
    const res = await this.client.query(EP.couriers, {
      work_started_date_from: null,
      work_started_date_till: null,
      status: null,
      search_text: null,
      offset: null,
      limit: 200,
    });
    return ((res.couriers as any[]) || []).map((c) => ({
      courierId: c.courier_id,
      fullName: c.full_name || "",
      phone: c.phone || "",
      statusName: statusName(c.status),
    }));
  }

  async getOrders({ courierId, date }: { courierId?: number | null; date: Date }): Promise<OrdersResult> {
    const id = courierId ?? (await this.resolveSelfCourierId());
    if (!id) {
      throw new Error("Не удалось определить courier_id. Выберите курьера в списке «Курьер».");
    }
    const { from, to } = dayRange(date);
    const res = await this.client.query(EP.courierInfo, {
      courier_id: id,
      from_datetime: isoWithTz(from),
      to_datetime: isoWithTz(to),
    });
    const wrap = (arr: any[] | undefined) =>
      (arr || []).map((o) => normalizeOrder(o, { source: this.id }));
    return {
      courierId: id,
      courier: res.courier || null,
      orders: wrap(res.orders),
      abandoned: wrap(res.abandoned_orders),
      cancelled: wrap(res.cancelled_orders),
    };
  }
}
