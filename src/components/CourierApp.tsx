"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Geolocation } from "@capacitor/geolocation";
import { ApiError } from "@/lib/dv/http";
import { DemoProvider } from "@/lib/dv/demo";
import { PartnerCabinetProvider } from "@/lib/dv/partner";
import { buildDayRoute, toCsv, toGpx, type BuiltRoute, type DistanceMode } from "@/lib/dv/planner";
import { formatDuration, formatKm, parseLatLon } from "@/lib/dv/geo";
import { exportFile } from "@/lib/dv/files";
import { httpRequest, isNative } from "@/lib/dv/transport";
import type { CourierItem, Order, OrdersResult, Provider, WhoAmI } from "@/lib/dv/types";

const RouteMap = dynamic(() => import("./RouteMap"), {
  ssr: false,
  loading: () => <div className="h-[340px] animate-pulse rounded-xl bg-[#1e2229] md:h-[480px]" />,
});

type Mode = "none" | "demo" | "partner";

const LS = {
  mode: "dv.mode",
  state: "dv.state",
  prefs: "dv.prefs",
};

interface Prefs {
  start: string;
  end: string;
  distance: DistanceMode;
  email: string;
}

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const inputCls =
  "w-full rounded-lg border border-[#2a2f3a] bg-[#1e2229] px-3 py-2 text-[15px] text-[#e7eaf0] outline-none focus:border-[#53bb01] focus:ring-1 focus:ring-[#53bb01]";
const btnCls =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-[#2a2f3a] bg-[#1e2229] px-3.5 py-2.5 text-sm text-[#e7eaf0] active:bg-[#272c36] disabled:opacity-50";
const btnPrimary =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-[#53bb01] bg-[#53bb01] px-4 py-2.5 text-sm font-semibold text-[#10240a] active:bg-[#7ad13a] disabled:opacity-50";

export default function CourierApp() {
  const [mode, setMode] = useState<Mode>("none");
  const [ready, setReady] = useState(false);
  const providerRef = useRef<Provider | null>(null);
  const partnerRef = useRef<PartnerCabinetProvider | null>(null);

  const [who, setWho] = useState<WhoAmI | null>(null);
  const [couriers, setCouriers] = useState<CourierItem[]>([]);
  const [courierId, setCourierId] = useState("");
  const [date, setDate] = useState(todayStr());
  const [prefs, setPrefs] = useState<Prefs>({ start: "", end: "", distance: "haversine", email: "" });

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState<OrdersResult | null>(null);
  const [route, setRoute] = useState<BuiltRoute | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const [loginOpen, setLoginOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [sessionCookie, setSessionCookie] = useState("");
  const [loginErr, setLoginErr] = useState("");
  const [native, setNative] = useState(false);

  const savePrefs = useCallback((p: Prefs) => {
    setPrefs(p);
    try {
      localStorage.setItem(LS.prefs, JSON.stringify(p));
    } catch {
      /* ignore */
    }
  }, []);

  const persistPartner = useCallback(() => {
    if (partnerRef.current) {
      try {
        localStorage.setItem(LS.state, JSON.stringify(partnerRef.current.state()));
      } catch {
        /* ignore */
      }
    }
  }, []);

  const loadIdentity = useCallback(async (p: Provider) => {
    const [w, list] = await Promise.all([p.whoami(), p.listCouriers().catch(() => [] as CourierItem[])]);
    setWho(w);
    setCouriers(list);
    setCourierId(w.courierId ? String(w.courierId) : list.length === 1 ? String(list[0].courierId) : "");
  }, []);

  const explain = (e: unknown) => {
    if (e instanceof ApiError) return e.humanMessage;
    return e instanceof Error ? e.message : String(e);
  };

  // Первичная инициализация: восстановить режим и сессию.
  useEffect(() => {
    setNative(isNative());
    let cancelled = false;
    (async () => {
      try {
        const rawPrefs = localStorage.getItem(LS.prefs);
        if (rawPrefs) {
          const p = JSON.parse(rawPrefs) as Prefs;
          setPrefs((old) => ({ ...old, ...p }));
          setEmail(p.email || "");
        }
        const m = (localStorage.getItem(LS.mode) as Mode) || "none";
        if (m === "demo") {
          providerRef.current = new DemoProvider();
          await loadIdentity(providerRef.current);
          if (!cancelled) setMode("demo");
        } else if (m === "partner") {
          const st = localStorage.getItem(LS.state);
          const pr = new PartnerCabinetProvider(st ? JSON.parse(st) : undefined);
          partnerRef.current = pr;
          await pr.verify();
          providerRef.current = pr;
          persistPartner();
          await loadIdentity(pr);
          if (!cancelled) setMode("partner");
        }
      } catch (e) {
        if (!cancelled) {
          setMode("none");
          setError(e instanceof ApiError && (e.notLoggedIn || e.errors.includes("invalid_session")) ? "Сессия истекла — войдите заново." : explain(e));
        }
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadIdentity, persistPartner]);

  const startDemo = async () => {
    setError("");
    setBusy(true);
    try {
      providerRef.current = new DemoProvider();
      partnerRef.current = null;
      localStorage.setItem(LS.mode, "demo");
      await loadIdentity(providerRef.current);
      setMode("demo");
      setData(null);
      setRoute(null);
      setLoginOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const doLogin = async () => {
    setLoginErr("");
    setBusy(true);
    try {
      const pr = new PartnerCabinetProvider();
      if (sessionCookie.trim()) await pr.loginWithSession(sessionCookie);
      else await pr.login(email.trim(), password);
      partnerRef.current = pr;
      providerRef.current = pr;
      localStorage.setItem(LS.mode, "partner");
      persistPartner();
      savePrefs({ ...prefs, email: email.trim() });
      setPassword("");
      setSessionCookie("");
      await loadIdentity(pr);
      setMode("partner");
      setData(null);
      setRoute(null);
      setError("");
      setLoginOpen(false);
    } catch (e) {
      setLoginErr(explain(e));
    } finally {
      setBusy(false);
    }
  };

  const doLogout = async () => {
    if (partnerRef.current) await partnerRef.current.logout();
    localStorage.removeItem(LS.mode);
    localStorage.removeItem(LS.state);
    providerRef.current = null;
    partnerRef.current = null;
    setMode("none");
    setWho(null);
    setCouriers([]);
    setData(null);
    setRoute(null);
  };

  const geo = async () => {
    setError("");
    try {
      const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 15000 });
      savePrefs({ ...prefs, start: `${pos.coords.latitude.toFixed(6)},${pos.coords.longitude.toFixed(6)}` });
    } catch (e) {
      setError("Не удалось определить местоположение: " + explain(e));
    }
  };

  const build = async () => {
    const p = providerRef.current;
    if (!p) return;
    setError("");
    setBusy(true);
    setSelected(null);
    try {
      const start = prefs.start.trim() ? parseLatLon(prefs.start) : null;
      const end = prefs.end.trim() ? parseLatLon(prefs.end) : null;
      if (prefs.start.trim() && !start) throw new Error("Старт: ожидаются координаты вида 55.75,37.61");
      if (prefs.end.trim() && !end) throw new Error("Финиш: ожидаются координаты вида 55.75,37.61");

      const [y, m, d] = date.split("-").map(Number);
      const res = await p.getOrders({ courierId: courierId ? Number(courierId) : null, date: new Date(y, m - 1, d, 12) });
      persistPartner();
      setData(res);
      const r = await buildDayRoute(res.orders, {
        start,
        end,
        mode: prefs.distance,
        fetchText: async (url) => {
          const r2 = await httpRequest({ url });
          return { status: r2.status, text: r2.text };
        },
      });
      setRoute(r);
    } catch (e) {
      if (e instanceof ApiError && (e.notLoggedIn || e.errors.includes("invalid_session"))) {
        setMode("none");
        localStorage.removeItem(LS.state);
        setError("Сессия истекла — войдите заново.");
      } else {
        setError(explain(e));
      }
    } finally {
      setBusy(false);
    }
  };

  const doExport = async (kind: "gpx" | "csv") => {
    if (!route) return;
    try {
      if (kind === "gpx") await exportFile(`route-${date}.gpx`, toGpx(route), "application/gpx+xml");
      else await exportFile(`route-${date}.csv`, toCsv(route), "text/csv");
    } catch (e) {
      setError("Не удалось сохранить файл: " + explain(e));
    }
  };

  const startPoint = useMemo(() => (prefs.start ? parseLatLon(prefs.start) : null), [prefs.start]);
  const endPoint = useMemo(() => (prefs.end ? parseLatLon(prefs.end) : null), [prefs.end]);
  const onSelect = useCallback((k: string) => setSelected(k), []);

  const ordersCount = data ? data.orders.length + data.abandoned.length + data.cancelled.length : 0;
  const providerLabel = mode === "demo" ? "Демо-данные" : mode === "partner" ? "partner.dostavista.ru" : "не подключено";

  return (
    <div className="min-h-screen bg-[#0f1115] pb-10 text-[#e7eaf0]" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <header className="sticky top-0 z-[500] flex flex-wrap items-center justify-between gap-3 border-b border-[#2a2f3a] bg-[#171a21] px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#53bb01] text-sm font-extrabold tracking-wide text-[#10240a]">
            DV
          </span>
          <div>
            <div className="font-semibold leading-tight">Достаvello</div>
            <div className="text-xs text-[#9aa3b2]">{providerLabel}</div>
          </div>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className={`h-2.5 w-2.5 rounded-full ${mode === "none" ? "bg-[#ef4a4a]" : "bg-[#53bb01]"}`} />
          <span className="max-w-[40vw] truncate text-[#9aa3b2]">
            {mode === "none" ? (ready ? "не авторизован" : "проверка…") : who?.name || who?.email || "подключено"}
          </span>
          {mode === "none" ? (
            <button className={btnCls} onClick={() => setLoginOpen(true)}>
              Войти
            </button>
          ) : (
            <button className={btnCls} onClick={doLogout}>
              Выйти
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] space-y-4 p-4">
        {error && (
          <div className="rounded-lg border border-[#ef4a4a]/50 bg-[#ef4a4a]/10 px-4 py-3 text-sm text-[#ffb3b3]">{error}</div>
        )}

        {mode === "none" && ready && (
          <section className="rounded-2xl border border-[#2a2f3a] bg-[#171a21] p-6 text-center">
            <h1 className="text-xl font-semibold">Кабинет курьера</h1>
            <p className="mx-auto mt-2 max-w-md text-sm text-[#9aa3b2]">
              Загружает ваши заказы из курьерско-партнёрского кабинета Достависты и строит оптимальный порядок
              объезда на день: забор всегда раньше доставки.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <button className={btnPrimary} onClick={() => setLoginOpen(true)}>
                Войти в кабинет
              </button>
              <button className={btnCls} onClick={startDemo} disabled={busy}>
                Посмотреть на демо-данных
              </button>
            </div>
            {!native && (
              <p className="mt-6 text-sm">
                <a className="font-semibold text-[#53bb01] underline" href="/dostavello.apk" download>
                  ⬇ Скачать приложение для Android (APK)
                </a>
              </p>
            )}
          </section>
        )}

        {mode !== "none" && (
          <>
            <section className="rounded-2xl border border-[#2a2f3a] bg-[#171a21] p-4">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                <label className="flex flex-col gap-1 text-xs text-[#9aa3b2]">
                  Дата
                  <input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} />
                </label>
                <label className="flex flex-col gap-1 text-xs text-[#9aa3b2]">
                  Курьер
                  <select className={inputCls} value={courierId} onChange={(e) => setCourierId(e.target.value)}>
                    <option value="">— авто —</option>
                    {couriers.map((c) => (
                      <option key={c.courierId} value={c.courierId}>
                        {c.fullName || c.phone || c.courierId}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs text-[#9aa3b2]">
                  Старт
                  <input
                    className={inputCls}
                    inputMode="decimal"
                    placeholder="55.75,37.61"
                    value={prefs.start}
                    onChange={(e) => savePrefs({ ...prefs, start: e.target.value })}
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs text-[#9aa3b2]">
                  Финиш
                  <input
                    className={inputCls}
                    inputMode="decimal"
                    placeholder="необязательно"
                    value={prefs.end}
                    onChange={(e) => savePrefs({ ...prefs, end: e.target.value })}
                  />
                </label>
                <label className="col-span-2 flex flex-col gap-1 text-xs text-[#9aa3b2] md:col-span-1">
                  Расстояния
                  <select
                    className={inputCls}
                    value={prefs.distance}
                    onChange={(e) => savePrefs({ ...prefs, distance: e.target.value as DistanceMode })}
                  >
                    <option value="haversine">по прямой ×1.3 (офлайн)</option>
                    <option value="osrm">по дорогам (OSRM)</option>
                  </select>
                </label>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button className={btnPrimary} onClick={build} disabled={busy}>
                  {busy ? "Загрузка…" : "Построить маршрут на день"}
                </button>
                <button className={btnCls} onClick={geo}>
                  📍 Моё местоположение
                </button>
                <button className={btnCls} onClick={() => doExport("gpx")} disabled={!route?.stops.length}>
                  GPX
                </button>
                <button className={btnCls} onClick={() => doExport("csv")} disabled={!route?.stops.length}>
                  CSV
                </button>
              </div>
              {route && route.warnings.length > 0 && (
                <ul className="mt-3 space-y-1 text-sm text-[#f0b429]">
                  {route.warnings.map((w, i) => (
                    <li key={i}>⚠ {w}</li>
                  ))}
                </ul>
              )}
            </section>

            {route && (
              <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Stat k="Точек" v={String(route.stops.length)} />
                <Stat k="Пробег" v={formatKm(route.totalKm)} good />
                <Stat k="Оценка времени" v={formatDuration(route.minutes)} />
                <Stat
                  k="Метод"
                  v={route.plan.exact ? "точный оптимум" : "эвристика"}
                  hint={route.distanceMode === "osrm" ? "дороги OSRM" : "по прямой"}
                />
              </section>
            )}

            <div className="grid gap-4 lg:grid-cols-[minmax(340px,1fr)_minmax(340px,1.2fr)]">
              <section className="rounded-2xl border border-[#2a2f3a] bg-[#171a21] p-4">
                <h2 className="mb-2 text-[15px] font-semibold">Порядок объезда</h2>
                {!route ? (
                  <p className="py-2 text-sm text-[#9aa3b2]">Нажмите «Построить маршрут на день».</p>
                ) : route.stops.length === 0 ? (
                  <p className="py-2 text-sm text-[#9aa3b2]">На эту дату нет точек для маршрута.</p>
                ) : (
                  <ol>
                    {route.stops.map((s) => {
                      const nav = `https://yandex.ru/maps/?rtext=~${s.lat},${s.lon}&rtt=auto`;
                      const view = `https://yandex.ru/maps/?pt=${s.lon},${s.lat}&z=17&l=map`;
                      return (
                        <li
                          key={s.key}
                          onClick={() => setSelected(s.key)}
                          className={`flex gap-3 border-t border-[#2a2f3a] py-3 first:border-t-0 ${
                            selected === s.key ? "bg-[#53bb01]/5" : ""
                          }`}
                        >
                          <div
                            className={`grid h-[30px] w-[30px] flex-none place-items-center rounded-full border text-[13px] font-bold ${
                              s.role === "pickup"
                                ? "border-[#4aa3ef] text-[#4aa3ef]"
                                : "border-[#2a2f3a] bg-[#1e2229]"
                            }`}
                          >
                            {s.n}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="break-words font-medium">{s.address || "(без адреса)"}</div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#9aa3b2]">
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-wide ${
                                  s.role === "pickup"
                                    ? "border-[#4aa3ef]/40 text-[#4aa3ef]"
                                    : "border-[#53bb01]/40 text-[#53bb01]"
                                }`}
                              >
                                {s.role === "pickup" ? "забор" : "доставка"}
                              </span>
                              <span>заказ #{s.orderId}</span>
                              {s.legKm > 0 && <span>+{formatKm(s.legKm)}</span>}
                            </div>
                            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                              {s.phone && (
                                <a className="text-[#53bb01]" href={`tel:${s.phone}`}>
                                  📞 Позвонить
                                </a>
                              )}
                              <a className="text-[#53bb01]" href={nav} target="_blank" rel="noreferrer">
                                🧭 Маршрут
                              </a>
                              <a className="text-[#53bb01]" href={view} target="_blank" rel="noreferrer">
                                🗺 На карте
                              </a>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </section>

              <section className="rounded-2xl border border-[#2a2f3a] bg-[#171a21] p-4">
                <h2 className="mb-2 text-[15px] font-semibold">Карта</h2>
                <RouteMap
                  stops={route?.stops ?? []}
                  start={route?.start ?? startPoint}
                  end={route?.end ?? endPoint}
                  selected={selected}
                  onSelect={onSelect}
                />
              </section>
            </div>

            {data && (
              <section className="rounded-2xl border border-[#2a2f3a] bg-[#171a21] p-4">
                <h2 className="mb-2 text-[15px] font-semibold">
                  Заказы дня <span className="font-normal text-[#9aa3b2]">({ordersCount})</span>
                </h2>
                <OrdersBlock title="Активные" orders={data.orders} />
                <OrdersBlock title="Пропущенные" orders={data.abandoned} />
                <OrdersBlock title="Отменённые" orders={data.cancelled} />
                {ordersCount === 0 && <p className="text-sm text-[#9aa3b2]">Заказов на эту дату нет.</p>}
              </section>
            )}
          </>
        )}
      </main>

      {loginOpen && (
        <div className="fixed inset-0 z-[1000] grid place-items-center bg-black/70 p-4" onClick={() => setLoginOpen(false)}>
          <div
            className="max-h-[90vh] w-full max-w-md overflow-auto rounded-2xl border border-[#2a2f3a] bg-[#171a21] p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg font-semibold">Вход в кабинет</h2>
            <p className="mt-1 text-sm text-[#9aa3b2]">
              Учётные данные курьера-партнёра Достависты. Пароль нигде не сохраняется — хранится только cookie сессии на
              этом устройстве.
            </p>
            <div className="mt-4 space-y-3">
              <label className="flex flex-col gap-1 text-xs text-[#9aa3b2]">
                E-mail
                <input
                  type="email"
                  autoComplete="username"
                  className={inputCls}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-[#9aa3b2]">
                Пароль
                <input
                  type="password"
                  autoComplete="current-password"
                  className={inputCls}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && doLogin()}
                />
              </label>
              <details className="text-sm text-[#9aa3b2]">
                <summary className="cursor-pointer">Войти по cookie сессии (если включена капча)</summary>
                <label className="mt-2 flex flex-col gap-1 text-xs">
                  Значение cookie p_session
                  <input className={inputCls} value={sessionCookie} onChange={(e) => setSessionCookie(e.target.value)} />
                </label>
                <p className="mt-1 text-xs">
                  Браузер → DevTools → Application → Cookies → partner.dostavista.ru.
                </p>
              </details>
              {loginErr && <div className="rounded-lg bg-[#ef4a4a]/10 px-3 py-2 text-sm text-[#ffb3b3]">{loginErr}</div>}
              <div className="flex flex-wrap gap-2 pt-1">
                <button className={btnPrimary} onClick={doLogin} disabled={busy}>
                  {busy ? "Вход…" : "Войти"}
                </button>
                <button className={btnCls} onClick={startDemo} disabled={busy}>
                  Демо
                </button>
                <button className={btnCls} onClick={() => setLoginOpen(false)}>
                  Отмена
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ k, v, good, hint }: { k: string; v: string; good?: boolean; hint?: string }) {
  return (
    <div className="rounded-xl border border-[#2a2f3a] bg-[#171a21] px-4 py-3">
      <div className={`text-xl font-bold ${good ? "text-[#53bb01]" : ""}`}>{v}</div>
      <div className="text-[11px] uppercase tracking-wide text-[#9aa3b2]">{k}</div>
      {hint && <div className="text-[11px] text-[#9aa3b2]">{hint}</div>}
    </div>
  );
}

function OrdersBlock({ title, orders }: { title: string; orders: Order[] }) {
  if (!orders.length) return null;
  return (
    <div className="mb-3">
      <div className="mb-1 text-xs uppercase tracking-wide text-[#9aa3b2]">
        {title} · {orders.length}
      </div>
      {orders.map((o) => (
        <div key={o.id} className="border-t border-[#2a2f3a] py-2 first:border-t-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">#{o.id}</span>
            <span className="rounded-full border border-[#2a2f3a] px-2 py-0.5 text-[10px] uppercase text-[#9aa3b2]">
              {o.statusName}
            </span>
            {o.cost != null && <span className="text-xs text-[#9aa3b2]">{o.cost} ₽</span>}
          </div>
          <div className="mt-1 text-xs text-[#9aa3b2]">
            {o.points.map((p, i) => (
              <div key={p.id} className={p.isVisited ? "line-through opacity-60" : ""}>
                {i === 0 ? "Забор" : `Доставка ${i}`}: {p.address || "—"}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
