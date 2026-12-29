// Быстрые скриншоты для визуальной проверки: node e2e/shot.mjs [baseUrl] [фильтр]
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
  if (!fresh) {
    await page.addInitScript((t) => {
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
  }
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  if (steps) await steps(page);
  await page.waitForTimeout(500);
  const file = join(outDir, `${name}.png`);
  await page.screenshot({ path: file });
  console.log('shot', name, errors.length ? '| ERRORS: ' + errors.join(' || ') : '');
  await ctx.close();
}

async function openSetupIfNeeded(page) {
  const toggle = page.getByTestId('setup-toggle');
  if ((await toggle.count()) && (await toggle.isVisible()) && (await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click();
    await page.waitForTimeout(200);
  }
}

const only = process.argv[3];
const run = async (name, opts) => {
  if (only && !name.includes(only)) return;
  await shot(name, opts);
};

/** Наполняем прогресс, чтобы экраны выглядели живыми. */
async function seedProgress(page) {
  await page.evaluate(() => {
    const now = Date.now();
    const day = 86400000;
    const cards = {};
    for (let i = 1; i <= 46; i++) {
      const id = `basics-${String(i).padStart(3, '0')}`;
      cards[id] = {
        wordId: id,
        reps: i % 3 === 0 ? 6 : 2,
        lapses: i % 7 === 0 ? 2 : 0,
        interval: i % 3 === 0 ? 21 : 3,
        ease: 2.5,
        dueAt: now + (i % 3 === 0 ? 5 * day : -day),
        lastReviewedAt: now - day,
        phase: i % 3 === 0 ? 'mastered' : 'review',
      };
    }
    const days = {};
    for (let d = 0; d < 12; d++) {
      if (d === 8) continue;
      const k = new Date(now - d * day);
      const key = `${k.getFullYear()}-${String(k.getMonth() + 1).padStart(2, '0')}-${String(k.getDate()).padStart(2, '0')}`;
      days[key] = { reviewed: 18 + ((d * 7) % 22), known: 12 + ((d * 3) % 9), learned: 4, xp: 160 + d * 11 };
    }
    const raw = JSON.parse(localStorage.getItem('lexi.progress.v1'));
    raw.cards = cards;
    raw.days = days;
    raw.bestStreak = 11;
    raw.favorites = ['basics-001', 'basics-005', 'food-002'];
    raw.settings.dailyGoal = 20;
    raw.settings.topics = [];
    localStorage.setItem('lexi.progress.v1', JSON.stringify(raw));
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
}

await run('mobile-hub-dark', { width: 390, height: 844, theme: 'dark', isMobile: true });
await run('mobile-hub-light', { width: 390, height: 844, theme: 'light', isMobile: true });
await run('desktop-hub-dark', { width: 1440, height: 900, theme: 'dark' });
await run('desktop-hub-seeded-dark', {
  width: 1440,
  height: 900,
  theme: 'dark',
  steps: seedProgress,
});
await run('mobile-hub-seeded-dark', {
  width: 390,
  height: 844,
  theme: 'dark',
  isMobile: true,
  steps: seedProgress,
});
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
await run('mobile-choice-dark', {
  width: 390,
  height: 844,
  theme: 'dark',
  isMobile: true,
  steps: async (page) => {
    await openSetupIfNeeded(page);
    await page.getByTestId('format-choice').scrollIntoViewIfNeeded();
    await page.click('[data-testid="format-choice"]');
    await page.click('[data-testid="start-session"]');
    await page.waitForTimeout(700);
  },
});
await run('mobile-typing-dark', {
  width: 390,
  height: 844,
  theme: 'dark',
  isMobile: true,
  steps: async (page) => {
    await openSetupIfNeeded(page);
    await page.getByTestId('format-typing').scrollIntoViewIfNeeded();
    await page.click('[data-testid="format-typing"]');
    await page.click('[data-testid="start-session"]');
    await page.waitForTimeout(700);
  },
});
await run('mobile-listening-dark', {
  width: 390,
  height: 844,
  theme: 'dark',
  isMobile: true,
  steps: async (page) => {
    await openSetupIfNeeded(page);
    await page.getByTestId('format-listening').scrollIntoViewIfNeeded();
    await page.click('[data-testid="format-listening"]');
    await page.click('[data-testid="start-session"]');
    await page.waitForTimeout(900);
  },
});
await run('desktop-choice-light', {
  width: 1440,
  height: 900,
  theme: 'light',
  steps: async (page) => {
    await page.getByTestId('format-choice').scrollIntoViewIfNeeded();
    await page.click('[data-testid="format-choice"]');
    await page.click('[data-testid="start-session"]');
    await page.waitForTimeout(700);
  },
});
await run('mobile-progress-dark', {
  width: 390,
  height: 1500,
  theme: 'dark',
  isMobile: true,
  steps: async (page) => {
    await seedProgress(page);
    await page.click('[data-testid="dock-progress"]');
    await page.waitForTimeout(500);
  },
});
await run('desktop-progress-dark', {
  width: 1440,
  height: 1000,
  theme: 'dark',
  steps: async (page) => {
    await seedProgress(page);
    await page.click('[data-testid="nav-progress"]');
    await page.waitForTimeout(500);
  },
});
await run('desktop-dictionary-dark', {
  width: 1440,
  height: 900,
  theme: 'dark',
  steps: async (page) => {
    await seedProgress(page);
    await page.click('[data-testid="nav-dictionary"]');
    await page.waitForTimeout(700);
  },
});
await run('mobile-dictionary-dark', {
  width: 390,
  height: 844,
  theme: 'dark',
  isMobile: true,
  steps: async (page) => {
    await page.click('[data-testid="dock-dictionary"]');
    await page.waitForTimeout(600);
  },
});
await run('mobile-settings-dark', {
  width: 390,
  height: 1400,
  theme: 'dark',
  isMobile: true,
  steps: async (page) => {
    await page.click('[data-testid="dock-settings"]');
    await page.waitForTimeout(500);
  },
});
await run('mobile-onboarding-1-light', { width: 390, height: 844, theme: 'light', isMobile: true, fresh: true });
await run('mobile-onboarding-2-dark', {
  width: 390,
  height: 844,
  theme: 'dark',
  isMobile: true,
  fresh: true,
  steps: async (page) => {
    await page.getByTestId('onboarding-next').click();
    await page.waitForTimeout(600);
  },
});
await run('mobile-onboarding-3-dark', {
  width: 390,
  height: 844,
  theme: 'dark',
  isMobile: true,
  fresh: true,
  steps: async (page) => {
    await page.getByTestId('onboarding-next').click();
    await page.waitForTimeout(400);
    await page.getByTestId('onboarding-next').click();
    await page.waitForTimeout(600);
  },
});
await run('desktop-onboarding-1-dark', { width: 1440, height: 900, theme: 'dark', fresh: true });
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
    const toggle = page.getByTestId('setup-toggle');
    if ((await toggle.count()) && (await toggle.isVisible()) && (await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
    await page.locator('.setup-grid .seg[aria-label="Слов в подходе"] button', { hasText: '10' }).click();
    await page.locator('[data-testid="start-session"]').scrollIntoViewIfNeeded();
    await page.click('[data-testid="start-session"]');
    await page.waitForTimeout(500);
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
