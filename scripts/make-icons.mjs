// Генерирует иконки Android (mipmap) из SVG. Запуск: node scripts/make-icons.mjs
import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";

const res = "android/app/src/main/res";
const GREEN = "#53bb01";
const DARK = "#10240a";

const text = (size, scale) => `
  <text x="${size / 2}" y="${size / 2}" text-anchor="middle" dominant-baseline="central"
        font-family="DejaVu Sans, Arial, sans-serif" font-weight="800" letter-spacing="${size * 0.01}"
        font-size="${size * scale}" fill="${DARK}">DV</text>`;

// Маршрут-«пунктир» с точкой — намёк на назначение приложения.
const deco = (size) => `
  <path d="M ${size * 0.26} ${size * 0.74} Q ${size * 0.5} ${size * 0.84} ${size * 0.74} ${size * 0.74}"
        stroke="${DARK}" stroke-width="${size * 0.022}" fill="none" stroke-dasharray="${size * 0.03} ${size * 0.03}" stroke-linecap="round"/>
  <circle cx="${size * 0.74}" cy="${size * 0.74}" r="${size * 0.03}" fill="${DARK}"/>`;

const full = (size, round) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
  <rect width="${size}" height="${size}" rx="${round ? size / 2 : size * 0.22}" fill="${GREEN}"/>
  ${text(size, 0.42).replace(`y="${size / 2}"`, `y="${size * 0.44}"`)}
  ${deco(size)}
</svg>`;

const foreground = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
  ${text(size, 0.28).replace(`y="${size / 2}"`, `y="${size * 0.47}"`)}
  ${deco(size).replaceAll(size * 0.26, size * 0.34)}
</svg>`;

const dens = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };

for (const [d, px] of Object.entries(dens)) {
  const dir = path.join(res, `mipmap-${d}`);
  fs.mkdirSync(dir, { recursive: true });
  await sharp(Buffer.from(full(px * 4, false))).resize(px, px).png().toFile(path.join(dir, "ic_launcher.png"));
  await sharp(Buffer.from(full(px * 4, true))).resize(px, px).png().toFile(path.join(dir, "ic_launcher_round.png"));
  const fg = Math.round((px * 108) / 48);
  await sharp(Buffer.from(foreground(fg * 4))).resize(fg, fg).png().toFile(path.join(dir, "ic_launcher_foreground.png"));
}

fs.writeFileSync(
  path.join(res, "values/ic_launcher_background.xml"),
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${GREEN}</color>\n</resources>\n`
);
const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
</adaptive-icon>
`;
for (const n of ["ic_launcher.xml", "ic_launcher_round.xml"]) {
  fs.writeFileSync(path.join(res, "mipmap-anydpi-v26", n), adaptive);
}
fs.rmSync(path.join(res, "drawable-v24"), { recursive: true, force: true });
fs.rmSync(path.join(res, "drawable/ic_launcher_background.xml"), { force: true });

// Публичная иконка для web-версии.
fs.mkdirSync("public", { recursive: true });
await sharp(Buffer.from(full(1024, false))).resize(512, 512).png().toFile("public/icon-512.png");
console.log("icons ok");
