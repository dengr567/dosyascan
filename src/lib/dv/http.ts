/**
 * Клиент API Достависты (порт src/lib/http.js): cookie-jar, CSRF, конверт ответа.
 *
 * Конверт: { is_successful, errors, parameter_errors, session, server_datetime }.
 * POST требует X-CSRF-Token из <meta name="csrf-token"> на главной странице.
 * Авторизация — cookie p_session.
 */
import { httpRequest } from "./transport";

export class CookieJar {
  cookies = new Map<string, string>();

  constructor(initial: Record<string, string> = {}) {
    for (const [k, v] of Object.entries(initial)) this.cookies.set(k, v);
  }

  absorb(lines: string[]) {
    for (const line of lines) {
      if (!line) continue;
      const [pair] = line.split(";");
      const idx = pair.indexOf("=");
      if (idx <= 0) continue;
      const name = pair.slice(0, idx).trim();
      const value = pair.slice(idx + 1).trim();
      if (value === "" || /expires=Thu, 01 Jan 1970/i.test(line)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  set(name: string, value: string | null | undefined) {
    if (!value) this.cookies.delete(name);
    else this.cookies.set(name, value);
  }

  get(name: string) {
    return this.cookies.get(name);
  }

  header() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  toJSON(): Record<string, string> {
    return Object.fromEntries(this.cookies);
  }
}

export class HttpError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

const HUMAN: Record<string, string> = {
  invalid_credentials: "Неверный логин или пароль.",
  missing_credentials: "Не заданы учётные данные: введите e-mail и пароль.",
  not_logged_in: "Сессия истекла — нужно войти заново.",
  invalid_session: "Сессия недействительна — нужно войти заново.",
  required_captcha:
    "Сервер требует капчу: войдите один раз в браузере и введите cookie p_session (раздел «Вход по cookie»).",
  invalid_csrf: "Сервер отклонил CSRF-токен — повторите вход.",
  invalid_parameters: "Сервер отклонил параметры запроса.",
  access_denied: "Нет доступа к этому объекту для текущего аккаунта.",
  unknown_method: "Сервер не знает такого метода — возможно, API изменился.",
};

export class ApiError extends Error {
  errors: string[];
  constructor(errors: string | string[], query = "") {
    const list = Array.isArray(errors) ? errors : [errors];
    super(`API ${query} вернул ошибку: ${list.join(", ")}`);
    this.name = "ApiError";
    this.errors = list;
  }
  get needsCaptcha() {
    return this.errors.includes("required_captcha");
  }
  get notLoggedIn() {
    return this.errors.includes("not_logged_in");
  }
  get humanMessage() {
    const known = this.errors.map((e) => HUMAN[e]).filter(Boolean);
    return known.length ? known.join(" ") : this.message;
  }
}

export interface ClientState {
  cookies: Record<string, string>;
  csrf: string | null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class ApiClient {
  baseUrl: string;
  jar: CookieJar;
  csrfToken: string | null;
  retries = 2;

  constructor(baseUrl: string, state?: Partial<ClientState>) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.jar = new CookieJar(state?.cookies || {});
    this.csrfToken = state?.csrf || null;
  }

  state(): ClientState {
    return { cookies: this.jar.toJSON(), csrf: this.csrfToken };
  }

  async bootstrap(): Promise<string> {
    const res = await this.raw("/", { method: "GET", csrf: false });
    const m = res.text.match(/name="csrf-token"\s+content="([^"]+)"/);
    if (!m) throw new HttpError("Не удалось найти csrf-token на странице входа", res.status);
    this.csrfToken = m[1];
    return m[1];
  }

  async ensureCsrf() {
    if (!this.csrfToken) await this.bootstrap();
    return this.csrfToken as string;
  }

  private async raw(path: string, { method = "GET", body, csrf = method !== "GET" }: { method?: "GET" | "POST"; body?: unknown; csrf?: boolean } = {}) {
    const url = path.startsWith("http") ? path : this.baseUrl + path;
    const headers: Record<string, string> = { Accept: "application/json, text/html;q=0.9" };
    const cookie = this.jar.header();
    if (cookie) headers.Cookie = cookie;
    if (csrf) headers["X-CSRF-Token"] = await this.ensureCsrf();

    let lastErr: unknown;
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      try {
        const res = await httpRequest({ url, method, headers, body });
        this.jar.absorb(res.setCookies);
        if (res.status >= 500 && attempt < this.retries) {
          lastErr = new HttpError(`HTTP ${res.status}`, res.status);
          await sleep(400 * (attempt + 1));
          continue;
        }
        if (res.status === 404) throw new HttpError(`HTTP 404: ${url}`, 404);
        return res;
      } catch (e) {
        if (e instanceof HttpError && e.status === 404) throw e;
        lastErr = e;
        if (attempt < this.retries) await sleep(400 * (attempt + 1));
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }

  /** Вызов API-метода с разбором конверта. */
  async query<T = Record<string, any>>(path: string, body: unknown = {}, method: "GET" | "POST" = "POST"): Promise<T> {
    const res = await this.raw(path, { method, body: method === "GET" ? undefined : body });
    let json: Record<string, any>;
    try {
      json = JSON.parse(res.text);
    } catch {
      throw new HttpError(`Ответ не JSON (HTTP ${res.status})`, res.status);
    }
    if (json.session && json.is_successful) this.jar.set("p_session", json.session);
    if (!json.is_successful) throw new ApiError(json.errors || ["unknown_error"], `${method} ${path}`);
    return json as T;
  }
}
