import type { NextConfig } from "next";

/**
 * Два режима сборки:
 *  - обычный (web-превью): сервер Next + /api/health + /api/proxy;
 *  - APK (NEXT_EXPORT=1): статический экспорт для Capacitor. В этом режиме
 *    route-обработчики (*.ts) не участвуют в сборке — pageExtensions
 *    ограничен только tsx (page.tsx / layout.tsx).
 */
const isExport = process.env.NEXT_EXPORT === "1";

const nextConfig: NextConfig = isExport
  ? {
      output: "export",
      images: { unoptimized: true },
      pageExtensions: ["tsx"],
    }
  : {};

export default nextConfig;
