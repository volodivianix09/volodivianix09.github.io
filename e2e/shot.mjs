// Быстрые скриншоты для визуальной проверки: node e2e/shot.mjs [baseUrl]
import { mkdirSync, readdirSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, '.shots');
mkdirSync(outDir, { recursive: true });
const base = process.argv[2] || 'http://127.0.0.1:4173';

function findChromium() {
  const baseDir = join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'ms-playwright');
  const dirs = readdirSync(baseDir).filter((d) => d.startsWith('chromium-')).sort().reverse();
  for (const d of dirs) {
    for (const sub of ['chrome-win64', 'chrome-win']) {
      const p = join(baseDir, d, sub, 'chrome.exe');
      if (existsSync(p)) return p;
    }
  }
  throw new Error('chromium not found');
}

const browser = await chromium.launch({ executablePath: findChromium(), args: ['--no-sandbox'] });

async function shot(name, { width, height, theme = 'dark', steps, isMobile = false, fresh = false }) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    colorScheme: theme,
    isMobile,
    hasTouch: isMobile,
    locale: 'ru-RU',
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('console: ' + m.text());
  });
  // Тема форсируется через настройки в localStorage до загрузки приложения.
  if (!fresh) await page.addInitScript((t) => {
    const key = 'lexi.progress.v1';
    if (!localStorage.getItem(key)) {
      localStorage.setItem(
        key,
        JSON.stringify({
          version: 1,
          cards: {},
          days: {},
          bestStreak: 0,
          settings: {
            dailyGoal: 20,
            direction: 'en-ru',
            autoSpeak: false,
            haptics: false,
            theme: t === 'dark' ? 'dark' : 'light',
            onboardingDone: true,
          },
        }),
      );
    }
  }, theme);
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  if (steps) await steps(page);
  await page.waitForTimeout(500);
  const file = join(outDir, `${name}.png`);
  await page.screenshot({ path: file });
  console.log('shot', name, errors.length ? '| ERRORS: ' + errors.join(' || ') : '');
  await ctx.close();
}

const only = process.argv[3];
const run = async (name, opts) => {
  if (only && !name.includes(only)) return Promise.resolve();
  return shot(name, opts);
};

await run('desktop-hub-light', { width: 1440, height: 900, theme: 'light' });
await run('desktop-hub-dark', { width: 1440, height: 900, theme: 'dark' });
await run('mobile-hub-dark', { width: 390, height: 844, theme: 'dark', isMobile: true });
await run('mobile-hub-light', { width: 390, height: 844, theme: 'light', isMobile: true });
await run('mobile-session-dark', {
  width: 390,
  height: 844,
  theme: 'dark',
  isMobile: true,
  steps: async (page) => {
    await page.click('[data-testid="start-session"]');
    await page.waitForTimeout(700);
  },
});
await run('mobile-session-flipped-dark', {
  width: 390,
  height: 844,
  theme: 'dark',
  isMobile: true,
  steps: async (page) => {
    await page.click('[data-testid="start-session"]');
    await page.waitForTimeout(600);
    await page.click('[data-testid="btn-flip"]');
    await page.waitForTimeout(900);
  },
});
await run('desktop-session-dark', {
  width: 1440,
  height: 900,
  theme: 'dark',
  steps: async (page) => {
    await page.click('[data-testid="start-session"]');
    await page.waitForTimeout(700);
  },
});
await run('desktop-session-flipped-light', {
  width: 1440,
  height: 900,
  theme: 'light',
  steps: async (page) => {
    await page.click('[data-testid="start-session"]');
    await page.waitForTimeout(600);
    await page.click('[data-testid="btn-flip"]');
    await page.waitForTimeout(900);
  },
});
await run('mobile-dictionary-dark', {
  width: 390,
  height: 844,
  theme: 'dark',
  isMobile: true,
  steps: async (page) => {
    await page.click('[data-testid="dock-dictionary"]');
    await page.waitForTimeout(500);
  },
});
await run('desktop-progress-dark', {
  width: 1440,
  height: 900,
  theme: 'dark',
  steps: async (page) => {
    await page.click('[data-testid="nav-progress"]');
    await page.waitForTimeout(500);
  },
});
await run('desktop-settings-light', {
  width: 1440,
  height: 900,
  theme: 'light',
  steps: async (page) => {
    await page.click('[data-testid="nav-settings"]');
    await page.waitForTimeout(500);
  },
});
await run('desktop-dictionary-expanded-light', {
  width: 1440,
  height: 900,
  theme: 'light',
  steps: async (page) => {
    await page.click('[data-testid="nav-dictionary"]');
    await page.waitForTimeout(400);
    await page.fill('[data-testid="dict-search"]', 'advice');
    await page.waitForTimeout(400);
    await page.click('.dict-row');
    await page.waitForTimeout(700);
  },
});
await run('mobile-onboarding-light', {
  width: 390,
  height: 844,
  theme: 'light',
  isMobile: true,
  fresh: true,
});
await run('mobile-summary-dark', {
  width: 390,
  height: 844,
  theme: 'dark',
  isMobile: true,
  steps: async (page) => {
    await page.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem('lexi.progress.v1'));
      raw.settings.dailyGoal = 10;
      raw.settings.onboardingDone = true;
      localStorage.setItem('lexi.progress.v1', JSON.stringify(raw));
    });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    await page.locator('.setup-grid .seg[aria-label="Слов в подходе"] button', { hasText: '10' }).click();
    await page.locator('[data-testid="start-session"]').scrollIntoViewIfNeeded();
    await page.click('[data-testid="start-session"]');
    await page.waitForTimeout(500);
    // один «повторю» и девять «знаю»
    await page.click('[data-testid="btn-learn"]');
    await page.waitForTimeout(700);
    for (let i = 0; i < 10; i++) {
      await page.click('[data-testid="btn-know"]');
      await page.waitForTimeout(560);
    }
    await page.waitForTimeout(900);
  },
});

await browser.close();
