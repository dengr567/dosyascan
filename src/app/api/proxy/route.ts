/**
 * Прокси для web-превью (в APK не используется — там нативный HTTP).
 * Разрешены только нужные хосты, чтобы не получить открытый прокси (SSRF).
 */
const ALLOWED_HOSTS = new Set(["partner.dostavista.ru", "router.project-osrm.org"]);

export const dynamic = "force-dynamic";

const UA =
  "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";

export async function POST(request: Request) {
  let payload: {
    url?: string;
    method?: string;
    headers?: Record<string, string>;
    body?: unknown;
  };
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "Некорректный запрос" }, { status: 400 });
  }

  let target: URL;
  try {
    target = new URL(String(payload.url));
  } catch {
    return Response.json({ error: "Некорректный URL" }, { status: 400 });
  }
  if (target.protocol !== "https:" || !ALLOWED_HOSTS.has(target.hostname)) {
    return Response.json({ error: "Хост не разрешён" }, { status: 403 });
  }

  const method = payload.method === "POST" ? "POST" : "GET";
  const headers: Record<string, string> = { "User-Agent": UA, Accept: "application/json, text/html;q=0.9" };
  for (const [k, v] of Object.entries(payload.headers || {})) {
    const key = k.toLowerCase();
    if (["cookie", "x-csrf-token", "content-type", "accept"].includes(key)) headers[k] = String(v);
  }
  if (payload.body !== undefined) headers["Content-Type"] = "application/json";

  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 30000);
    const res = await fetch(target.toString(), {
      method,
      headers,
      body: payload.body === undefined ? undefined : JSON.stringify(payload.body),
      redirect: "follow",
      signal: ctl.signal,
    });
    clearTimeout(timer);
    const text = await res.text();
    return Response.json({ status: res.status, setCookies: res.headers.getSetCookie(), text });
  } catch (e) {
    return Response.json(
      { error: `Не удалось связаться с ${target.hostname}: ${(e as Error).message}` },
      { status: 502 }
    );
  }
}
