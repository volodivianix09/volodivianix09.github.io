// Генерация PNG-иконок PWA из векторного макета: node scripts/make-icons.mjs
import { mkdirSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public', 'icons');
mkdirSync(outDir, { recursive: true });

function findChromium() {
  const base = join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'ms-playwright');
  if (!existsSync(base)) throw new Error('ms-playwright not found: ' + base);
  const dirs = readdirSync(base).filter((d) => d.startsWith('chromium-')).sort().reverse();
  for (const d of dirs) {
    for (const sub of ['chrome-win64', 'chrome-win']) {
      for (const exe of ['chrome.exe', 'headless_shell.exe']) {
        const p = join(base, d, sub, exe);
        if (existsSync(p)) return p;
      }
    }
  }
  throw new Error('Chromium executable not found in ' + base);
}

function iconSvg(size, scale = 1) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="40" y1="20" x2="470" y2="500" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#6C5CFF"/>
      <stop offset=".55" stop-color="#8B5CF6"/>
      <stop offset="1" stop-color="#D946EF"/>
    </linearGradient>
    <linearGradient id="card" x1="200" y1="140" x2="420" y2="420" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#FFFDF8"/>
      <stop offset="1" stop-color="#EFE9DD"/>
    </linearGradient>
    <radialGradient id="sun" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(430 70) rotate(50) scale(230)">
      <stop offset="0" stop-color="#FFC15E" stop-opacity=".8"/>
      <stop offset="1" stop-color="#FFC15E" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="512" height="512" fill="url(#bg)"/>
  <rect width="512" height="512" fill="url(#sun)"/>
  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
    <g transform="rotate(-11 220 290)">
      <rect x="108" y="150" width="192" height="252" rx="54" fill="#FFFDF8" opacity=".5"/>
    </g>
    <g transform="rotate(8 318 272)">
      <rect x="196" y="126" width="212" height="286" rx="62" fill="url(#card)"/>
      <rect x="242" y="198" width="122" height="34" rx="17" fill="#17182B" opacity=".85"/>
      <rect x="242" y="254" width="82" height="34" rx="17" fill="#17182B" opacity=".26"/>
      <circle cx="358" cy="344" r="30" fill="#FF8A4C"/>
    </g>
  </g>
</svg>`;
}

const targets = [
  { file: 'icon-192.png', size: 192, scale: 0.78 },
  { file: 'icon-512.png', size: 512, scale: 0.78 },
  { file: 'maskable-512.png', size: 512, scale: 0.6 },
  { file: 'apple-touch-icon.png', size: 180, scale: 0.82 },
];

const exe = findChromium();
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
const page = await browser.newPage();
for (const t of targets) {
  await page.setViewportSize({ width: t.size, height: t.size });
  await page.setContent(
    `<!doctype html><html><body style="margin:0;background:#0D1020">${iconSvg(t.size, t.scale)}</body></html>`,
  );
  const buf = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: t.size, height: t.size } });
  writeFileSync(join(outDir, t.file), buf);
  console.log('written', t.file, buf.length, 'bytes');
}
await browser.close();
