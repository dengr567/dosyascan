import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Достаvello — кабинет курьера",
  description: "Маршрут на день для курьера Достависты: заказы, оптимальный порядок объезда, карта, GPX/CSV.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#171a21",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru">
      <body className="bg-[#0f1115] text-[#e7eaf0] antialiased">{children}</body>
    </html>
  );
}
