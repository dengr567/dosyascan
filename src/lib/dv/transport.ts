/**
 * Транспорт HTTP.
 *
 *  - В APK (Capacitor) запросы идут нативным стеком Android через CapacitorHttp:
 *    нет CORS, можно вручную выставлять заголовок Cookie и читать Set-Cookie.
 *  - В обычном браузере (web-превью) запросы проходят через серверный
 *    прокси /api/proxy (браузер сам не может ни CORS, ни Cookie).
 */
import { Capacitor, CapacitorHttp } from "@capacitor/core";

export interface HttpReq {
  url: string;
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
}

export interface HttpRes {
  status: number;
  setCookies: string[];
  text: string;
}

export function isNative(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/** Разбить склеенный Set-Cookie, не трогая запятые внутри Expires. */
export function splitSetCookie(value: string | null | undefined): string[] {
  if (!value) return [];
  return value.split(/,(?=\s*[^;=\s]+=)/g).map((s) => s.trim()).filter(Boolean);
}

export async function httpRequest(req: HttpReq): Promise<HttpRes> {
  const method = req.method || "GET";
  const headers = req.headers || {};

  if (isNative()) {
    const res = await CapacitorHttp.request({
      url: req.url,
      method,
      headers: {
        ...(req.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      data: req.body,
      responseType: "text",
      connectTimeout: req.timeoutMs ?? 30000,
      readTimeout: req.timeoutMs ?? 30000,
    });
    const setCookies: string[] = [];
    for (const [k, v] of Object.entries(res.headers || {})) {
      if (k.toLowerCase() === "set-cookie") {
        if (Array.isArray(v)) setCookies.push(...(v as string[]).flatMap(splitSetCookie));
        else setCookies.push(...splitSetCookie(String(v)));
      }
    }
    const text = typeof res.data === "string" ? res.data : JSON.stringify(res.data ?? "");
    return { status: res.status, setCookies, text };
  }

  const r = await fetch("/api/proxy", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: req.url, method, headers, body: req.body }),
  });
  if (!r.ok) {
    let msg = `Прокси вернул HTTP ${r.status}`;
    try {
      const j = await r.json();
      if (j?.error) msg = j.error;
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  const j = (await r.json()) as HttpRes;
  return { status: j.status, setCookies: j.setCookies || [], text: j.text || "" };
}
