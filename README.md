# Достаvello — кабинет курьера Достависты (Android APK + web)

Порт проекта [goshva/dostavista-dostavello](https://github.com/goshva/dostavista-dostavello) в мобильное приложение.
Вся логика (клиент `partner.dostavista.ru`, нормализация заказов, маршрутизатор Хелд—Карп / жадный + relocate,
GPX/CSV) перенесена на TypeScript и работает **прямо в телефоне** — отдельный Node-сервер не нужен.

## Готовый APK

`public/dostavello.apk` (также доступен по ссылке `/dostavello.apk` на web-версии).
Подписан debug-ключом — ставится на любой Android 6.0+ (разрешите «установку из неизвестных источников»).
Для публикации в Google Play пересоберите `assembleRelease` и подпишите своим ключом.

## Что умеет

- вход по e-mail/паролю курьера-партнёра или по cookie `p_session` (если на входе капча);
- заказы на выбранную дату (активные / пропущенные / отменённые);
- маршрут на день: забор раньше доставки, точный оптимум до 16 точек, дальше эвристика;
- расстояния «по прямой ×1.3» (офлайн) или по дорогам (OSRM);
- карта Leaflet + OpenStreetMap, список с «Позвонить» / «Маршрут» / «На карте» (Яндекс.Карты);
- «Моё местоположение» как старт, выгрузка GPX и CSV через системное меню «Поделиться»;
- демо-режим без аккаунта.

## Как это устроено

| Слой | Где |
| --- | --- |
| Ядро (geo, route, model, planner, partner, demo) | `src/lib/dv/*` |
| Транспорт: в APK — нативный `CapacitorHttp` (без CORS, ручной Cookie), в браузере — `/api/proxy` | `src/lib/dv/transport.ts`, `src/app/api/proxy/route.ts` |
| UI | `src/components/CourierApp.tsx`, `RouteMap.tsx` |
| Android-проект | `android/` (Capacitor 7) |

Прокси `/api/proxy` пускает только `partner.dostavista.ru` и `router.project-osrm.org`.
Сессия хранится в `localStorage` приложения; пароль не сохраняется.

## Сборка APK

Нужны Node 20+, JDK 21, Android SDK (platform 35, build-tools 35).

```bash
npm ci
ANDROID_HOME=/путь/к/sdk JAVA_HOME=/путь/к/jdk21 bash scripts/build-apk.sh
# → public/dostavello.apk
```

Скрипт: `NEXT_EXPORT=1 next build` (статический экспорт) → `cap sync android` → `gradlew assembleDebug`.
Иконки: `node scripts/make-icons.mjs`. Также есть GitHub Actions `.github/workflows/android.yml`.

## Важно

API кабинета партнёра недокументирован и может измениться; использование — на ваш риск и только с вашим аккаунтом
(см. раздел «Юридическая рамка» оригинального README). Приложение только читает данные.
