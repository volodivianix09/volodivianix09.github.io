// E2E-проверка Lexi: node e2e/run.mjs
// Поднимает собранный preview-сервер на 4174 и прогоняет сценарии в Chromium.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4174;
const BASE = `http://127.0.0.1:${PORT}`;
const tmpDir = join(root, '.tmp-e2e');
rmSync(tmpDir, { recursive: true, force: true });
mkdirSync(tmpDir, { recursive: true });

function findChromium() {
  const dir = join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'ms-playwright');
  const versions = readdirSync(dir)
    .filter((d) => d.startsWith('chromium-'))
    .sort()
    .reverse();
  for (const v of versions) {
    for (const sub of ['chrome-win64', 'chrome-win']) {
      const exe = join(dir, v, sub, 'chrome.exe');
      if (existsSync(exe)) return exe;
    }
  }
  throw new Error('Chromium не найден в ' + dir);
}

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* ещё не поднялся */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Preview-сервер не ответил: ' + url);
}

const viteBin = join(root, 'node_modules', 'vite', 'bin', 'vite.js');
const server = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--bypass-lock'], {
  cwd: root,
  stdio: 'ignore',
});
let browser;
const failures = [];
let passed = 0;

const results = [];
async function test(name, fn) {
  const started = Date.now();
  try {
    await fn();
    passed += 1;
    results.push({ name, ok: true });
    console.log(`  \u2713 ${name} (${Date.now() - started} мс)`);
  } catch (e) {
    failures.push({ name, err: e });
    results.push({ name, ok: false, err: e.message });
    console.log(`  \u2717 ${name}\n      ${String(e && e.stack ? e.stack : e).split('\n').slice(0, 4).join('\n      ')}`);
  }
}

const DEFAULT_SETTINGS = {
  dailyGoal: 20,
  direction: 'en-ru',
  autoSpeak: false,
  haptics: false,
  theme: 'dark',
  onboardingDone: true,
  cardMode: 'visible',
  firstLessonDone: false,
};

async function openPage(opts = {}) {
  const context = await browser.newContext({
    viewport: opts.viewport ?? { width: 1360, height: 880 },
    locale: 'ru-RU',
    colorScheme: opts.theme ?? 'dark',
    isMobile: !!opts.mobile,
    hasTouch: !!opts.mobile,
    acceptDownloads: true,
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('console: ' + m.text());
  });
  if (opts.seed !== false) {
    const patch = opts.settings ?? {};
    await page.addInitScript((s) => {
      if (!sessionStorage.getItem('__lexi_seeded')) {
        localStorage.setItem(
          'lexi.progress.v1',
          JSON.stringify({ version: 1, cards: {}, days: {}, bestStreak: 0, settings: s }),
        );
        sessionStorage.setItem('__lexi_seeded', '1');
      }
    }, { ...DEFAULT_SETTINGS, ...patch });
  }
  return { context, page, errors };
}

const count = async (page) => (await page.getByTestId('session-count').textContent()).replace(/\s+/g, ' ').trim();
const frontWord = async (page) => (await page.locator('.card-slot [data-testid="card-word"]').textContent()).trim();

async function waitCount(page, expected, timeout = 4000) {
  await page.waitForFunction(
    (exp) => {
      const el = document.querySelector('[data-testid="session-count"]');
      return el && el.textContent.replace(/\s+/g, ' ').trim() === exp;
    },
    expected,
    { timeout },
  );
}

async function waitSecondCard(page, timeout = 6000) {
  await page.waitForFunction(
    () => {
      const el = document.querySelector('[data-testid="session-count"]');
      return el && el.textContent.replace(/\s+/g, ' ').trim().startsWith('2 / 2');
    },
    null,
    { timeout },
  );
}

async function openSetup(page) {
  const toggle = page.getByTestId('setup-toggle');
  if ((await toggle.count()) > 0 && (await toggle.isVisible())) {
    const expanded = (await toggle.getAttribute('aria-expanded')) === 'true';
    if (!expanded) await toggle.click();
  }
}

async function chooseSize(page, size) {
  await openSetup(page);
  const mobile = (await page.viewportSize()).width < 1024;
  if (mobile) {
    await page.locator('.setup-grid .seg[aria-label="Слов в подходе"] button', { hasText: String(size) }).click();
  } else {
    await page.locator('.setup-grid .seg[aria-label="Слов в подходе"] button', { hasText: String(size) }).click();
  }
}

async function startSession(page) {
  const btn = page.getByTestId('start-session');
  await btn.scrollIntoViewIfNeeded();
  await btn.click();
  await page.locator('[data-testid="swipe-card"]').waitFor({ state: 'visible', timeout: 4000 });
}

async function clickAndWaitCount(page, testid, expected) {
  await page.getByTestId(testid).click();
  await waitCount(page, expected);
}

async function dragCard(page, dx, dy = 0, opts = {}) {
  const box = await page.locator('[data-testid="swipe-card"]').boundingBox();
  assert.ok(box, 'карточка не найдена');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + dx, cy + dy, { steps: opts.steps ?? 10 });
  if (opts.hold) {
    await page.waitForTimeout(opts.hold);
  }
  if (opts.cancel) {
    await page.keyboard.press('Escape');
  }
  await page.mouse.up();
}

async function run() {
  await waitForServer(BASE + '/');
  browser = await chromium.launch({ executablePath: findChromium(), args: ['--no-sandbox'] });

  // ------------------------------------------------------------------
  await test('1. Онбординг: выбор тем галочками, направления и цели; сохранение после перезагрузки', async () => {
    const { context, page, errors } = await openPage({ mobile: true, viewport: { width: 390, height: 844 }, seed: false });
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    const dialog = page.locator('.onboarding');
    await dialog.waitFor({ state: 'visible' });
    assert.match(await dialog.locator('h1').innerText(), /Учи слова свайпами/);

    // Шаг 1 — знакомство; переходим к выбору тем.
    await dialog.getByTestId('onboarding-next').click();
    await dialog.getByTestId('topic-all').waitFor({ state: 'visible' });

    // По умолчанию отмечены все 12 тем
    const allChip = dialog.getByTestId('topic-all');
    assert.equal(await allChip.getAttribute('aria-pressed'), 'true');
    for (const id of ['basics', 'people', 'emotions', 'food', 'travel', 'city', 'home', 'work', 'nature', 'body', 'time', 'tech']) {
      assert.equal(await dialog.getByTestId(`topic-${id}`).getAttribute('aria-pressed'), 'true', `тема ${id} должна быть отмечена`);
    }
    assert.match(await dialog.locator('.onboarding-label-hint').innerText(), /все 12 тем/);

    // Клик по теме сужает выбор до неё, затем добавляем вторую
    await dialog.getByTestId('topic-food').click();
    assert.equal(await dialog.getByTestId('topic-food').getAttribute('aria-pressed'), 'true');
    assert.equal(await dialog.getByTestId('topic-travel').getAttribute('aria-pressed'), 'false');
    assert.equal(await allChip.getAttribute('aria-pressed'), 'false');
    await dialog.getByTestId('topic-travel').click();
    assert.equal(await dialog.getByTestId('topic-travel').getAttribute('aria-pressed'), 'true');
    assert.match(await dialog.locator('.onboarding-label-hint').innerText(), /2 темы\s*·\s*840\s*слов/);
    // Снятие темы убирает её из выбора
    await dialog.getByTestId('topic-food').click();
    assert.equal(await dialog.getByTestId('topic-food').getAttribute('aria-pressed'), 'false');
    assert.match(await dialog.locator('.onboarding-label-hint').innerText(), /1 тема\s*·\s*420\s*слов/);
    await dialog.getByTestId('topic-food').click();

    // Режим карточек: по умолчанию «с переводом сразу», переключается на «без перевода»
    // Шаг 2 — темы; переходим к ритму и направлению.
    await dialog.getByTestId('onboarding-next').click();
    await dialog.getByTestId('onboarding-cardmode-visible').waitFor({ state: 'visible' });

    assert.equal(await dialog.getByTestId('onboarding-cardmode-visible').getAttribute('aria-pressed'), 'true');
    assert.equal(await dialog.getByTestId('onboarding-cardmode-quiz').getAttribute('aria-pressed'), 'false');
    await dialog.getByTestId('onboarding-cardmode-quiz').click();
    assert.equal(await dialog.getByTestId('onboarding-cardmode-quiz').getAttribute('aria-pressed'), 'true');
    await dialog.getByTestId('onboarding-cardmode-visible').click();
    assert.equal(await dialog.getByTestId('onboarding-cardmode-visible').getAttribute('aria-pressed'), 'true');

    await dialog.locator('.seg-btn', { hasText: 'RU → EN' }).click();
    await dialog.locator('.seg-btn', { hasText: '30 слов' }).click();
    await page.getByTestId('onboarding-start').click();
    await page.locator('.onboarding').waitFor({ state: 'detached' });
    await openSetup(page);
    assert.equal(await page.getByTestId('dir-ru-en').getAttribute('aria-pressed'), 'true');
    assert.match(await page.locator('.hub-goal .ring').getAttribute('aria-label'), /0 из 30/);
    assert.match(await page.locator('.hub-setup .setup-selected').innerText(), /2 темы\s*·\s*840\s*слов/);
    assert.equal(await page.getByTestId('topic-food').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.getByTestId('topic-basics').getAttribute('aria-pressed'), 'false');

    // Подход собирается только из выбранных тем
    await page.getByTestId('start-session').scrollIntoViewIfNeeded();
    await page.getByTestId('start-session').click();
    await page.locator('[data-testid="swipe-card"]').waitFor({ state: 'visible' });
    // Режим по умолчанию — с переводом сразу: перевод виден без нажатий, кнопки «Перевод» нет
    assert.equal(await page.getByTestId('btn-flip').count(), 0, 'в режиме с переводом кнопка переворота не нужна');
    const visibleTranslation = await page.locator('.card-slot [data-testid="card-translation"]').innerText();
    assert.ok(visibleTranslation.trim().length > 0, 'перевод должен быть виден сразу');
    const tag = (await page.locator('.card-slot .card-tag').first().innerText()).trim();
    assert.ok(['Еда', 'Путешествия'].includes(tag), 'карточка должна быть из выбранных тем, получено: ' + tag);
    await page.getByRole('button', { name: 'Выйти из подхода' }).click();

    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await page.locator('.onboarding').count(), 0);
    await openSetup(page);
    assert.equal(await page.getByTestId('dir-ru-en').getAttribute('aria-pressed'), 'true');
    assert.match(await page.locator('.hub-goal .ring').getAttribute('aria-label'), /0 из 30/);
    assert.match(await page.locator('.hub-setup .setup-selected').innerText(), /2 темы\s*·\s*840\s*слов/);
    assert.deepEqual(errors, []);
    await context.close();
  });

  // ------------------------------------------------------------------
  await test('2. Хаб: темы-галочки, уровень, размер и режим; выбор сохраняется', async () => {
    const { context, page, errors } = await openPage();
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await page.getByTestId('start-session').waitFor({ state: 'visible' });
    assert.match(await page.getByTestId('start-session').innerText(), /20 слов/);
    assert.match(await page.locator('.hub-setup .setup-selected').innerText(), /все 12 тем/);
    assert.equal(await page.getByTestId('topic-all').getAttribute('aria-pressed'), 'true');

    // Из «Все темы» клик по теме сужает выбор до неё
    await page.getByTestId('topic-food').click();
    assert.equal(await page.getByTestId('topic-food').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.getByTestId('topic-travel').getAttribute('aria-pressed'), 'false');
    assert.equal(await page.getByTestId('topic-all').getAttribute('aria-pressed'), 'false');
    assert.match(await page.locator('.hub-setup .setup-selected').innerText(), /1 тема\s*·\s*420\s*слов/);

    // Добавляем вторую тему
    await page.getByTestId('topic-travel').click();
    assert.match(await page.locator('.hub-setup .setup-selected').innerText(), /2 темы\s*·\s*840\s*слов/);
    // Снимаем первую — остаётся только «Путешествия»
    await page.getByTestId('topic-food').click();
    assert.equal(await page.getByTestId('topic-food').getAttribute('aria-pressed'), 'false');
    assert.equal(await page.getByTestId('topic-travel').getAttribute('aria-pressed'), 'true');
    assert.match(await page.locator('.hub-setup .setup-selected').innerText(), /1 тема\s*·\s*420\s*слов/);

    // Направление и выбранные темы переживают перезагрузку
    await page.getByTestId('dir-ru-en').click();
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await page.getByTestId('dir-ru-en').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.getByTestId('topic-travel').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.getByTestId('topic-food').getAttribute('aria-pressed'), 'false');

    // Уровень C1 + «Путешествия» + 10 слов: карточка именно из этой подборки
    await page.getByRole('button', { name: 'C1', exact: true }).click();
    await chooseSize(page, 10);
    assert.match(await page.getByTestId('start-session').innerText(), /10 слов/);
    await page.getByTestId('start-session').scrollIntoViewIfNeeded();
    await page.getByTestId('start-session').click();
    await page.locator('[data-testid="swipe-card"]').waitFor({ state: 'visible' });
    assert.equal((await page.locator('.card-slot .card-tag').innerText()).trim(), 'Путешествия');
    assert.equal((await page.locator('.card-slot .card-level').innerText()).trim(), 'C1');
    await page.getByRole('button', { name: 'Выйти из подхода' }).click();

    // «Все темы» возвращают полный набор
    await page.getByTestId('topic-all').click();
    assert.match(await page.locator('.hub-setup .setup-selected').innerText(), /все 12 тем/);
    assert.equal(await page.getByTestId('topic-food').getAttribute('aria-pressed'), 'true');

    // Режим «Повторение» без изученных слов недоступен, «Умный» — доступен
    await page.locator('.seg[aria-label="Режим подхода"] .seg-btn', { hasText: 'Повторение' }).click();
    assert.equal(await page.getByTestId('start-session').isDisabled(), true, 'в режиме «Повторение» без изученных слов старт должен быть недоступен');
    await page.locator('.seg[aria-label="Режим подхода"] .seg-btn', { hasText: 'Умный' }).click();
    assert.equal(await page.getByTestId('start-session').isDisabled(), false);
    assert.deepEqual(errors, []);
    await context.close();
  });

  // ------------------------------------------------------------------
  await test('3. Сессия: «Повторить» возвращает слово, «Вернуть» откатывает свайп', async () => {
    const { context, page, errors } = await openPage();
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await chooseSize(page, 10);
    await startSession(page);
    assert.equal(await count(page), '1 / 10');
    const w0 = await frontWord(page);

    // Свайп влево: слово возвращается в очередь, появляется уведомление
    await clickAndWaitCount(page, 'btn-learn', '2 / 11');
    await page.locator('.card-notice').waitFor({ state: 'visible' });
    assert.match(await page.locator('.card-notice').innerText(), /Вернём позже/);
    const noticeText = await page.locator('.card-notice').innerText();
    assert.ok(noticeText.includes(w0), 'в уведомлении должно быть слово ' + w0 + ': ' + noticeText);

    const w1 = await frontWord(page);
    await clickAndWaitCount(page, 'btn-know', '3 / 11');
    const w3 = await frontWord(page);
    assert.notEqual(w3, w1);
    await clickAndWaitCount(page, 'btn-know', '4 / 11');
    await clickAndWaitCount(page, 'btn-know', '5 / 11');
    // Слово w0 было возвращено на позицию +3 и теперь снова наверху
    assert.equal(await frontWord(page), w0, 'слово после «Повторить» должно вернуться через 3 карточки');

    // Возврат последнего свайпа
    await page.getByRole('button', { name: 'Вернуть последнюю карточку' }).click();
    await waitCount(page, '4 / 11');
    assert.notEqual(await frontWord(page), w0);
    await clickAndWaitCount(page, 'btn-know', '5 / 11');
    assert.equal(await frontWord(page), w0);
    await clickAndWaitCount(page, 'btn-know', '6 / 11');
    assert.deepEqual(errors, []);
    await context.close();
  });

  // ------------------------------------------------------------------
  await test('4. Жесты: перетаскивание со штампами, возврат, свайп влево, тап-переворот (режим без перевода)', async () => {
    const { context, page, errors } = await openPage({ settings: { cardMode: 'quiz' } });
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await chooseSize(page, 10);
    await startSession(page);
    const w0 = await frontWord(page);

    // Тянем вправо, но недостаточно — пружинный возврат
    const box = await page.locator('[data-testid="swipe-card"]').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2, { steps: 6 });
    await page.waitForTimeout(60);
    const stampOpacity = await page.locator('.swipe-stamp--know').evaluate((el) => Number(getComputedStyle(el).opacity));
    assert.ok(stampOpacity > 0.2 && stampOpacity < 1, 'штамп «Знаю» должен проявляться пропорционально сдвигу: ' + stampOpacity);
    await page.waitForTimeout(180);
    await page.mouse.up();
    await page.waitForTimeout(600);
    assert.equal(await frontWord(page), w0, 'после короткого сдвига карточка должна вернуться');
    assert.equal(await count(page), '1 / 10');

    // Полноценный свайп вправо мышью
    await dragCard(page, 170);
    await waitCount(page, '2 / 10');
    const w1 = await frontWord(page);
    assert.notEqual(w1, w0);

    // Свайп влево мышью (после «Повторить» в подходе становится на один свайп больше)
    await dragCard(page, -170);
    await waitCount(page, '3 / 11');
    await page.locator('.card-notice').waitFor({ state: 'visible' });
    assert.match(await page.locator('.card-notice').innerText(), new RegExp(w1.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

    // Тап по карточке — переворот
    const w2 = await frontWord(page);
    assert.ok(w2.length > 0);
    const box2 = await page.locator('[data-testid="swipe-card"]').boundingBox();
    await page.mouse.click(box2.x + box2.width / 2, box2.y + box2.height / 2);
    await page.waitForTimeout(750);
    assert.equal(await page.locator('.card-inner').getAttribute('data-face'), 'back', 'карточка должна перевернуться');
    assert.ok(await page.locator('.card-slot .card-face').evaluate((el) => el.classList.contains('card-back')));
    assert.ok((await page.locator('.card-slot [data-testid="card-translation"]').innerText()).length > 0);
    assert.equal(await count(page), '3 / 11', 'переворот не должен менять счётчик');

    // Свайп по перевёрнутой карточке тоже работает
    await dragCard(page, 170);
    await waitCount(page, '4 / 11');
    assert.deepEqual(errors, []);
    await context.close();
  });

  // ------------------------------------------------------------------
  await test('5. Клавиатура: Пробел — переворот, ←/→ — свайпы, Z — вернуть, Esc — выход', async () => {
    const { context, page, errors } = await openPage({ settings: { cardMode: 'quiz' } });
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await chooseSize(page, 10);
    await startSession(page);
    await page.keyboard.press('Space');
    await page.waitForTimeout(700);
    assert.equal(await page.locator('.card-inner').getAttribute('data-face'), 'back');
    await page.keyboard.press('Space');
    await page.waitForTimeout(700);
    assert.equal(await page.locator('.card-inner').getAttribute('data-face'), 'front');

    await page.keyboard.press('ArrowRight');
    await waitCount(page, '2 / 10');
    await page.keyboard.press('ArrowLeft');
    await waitCount(page, '3 / 11');
    await page.keyboard.press('z');
    await waitCount(page, '2 / 10');
    await page.keyboard.press('Escape');
    await page.getByTestId('start-session').waitFor({ state: 'visible' });
    assert.equal(await page.locator('[data-testid="swipe-card"]').count(), 0);
    assert.deepEqual(errors, []);
    await context.close();
  });

  // ------------------------------------------------------------------
  await test('6. Двойной клик по «Знаю» не проматывает две карточки', async () => {
    const { context, page, errors } = await openPage();
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await chooseSize(page, 10);
    await startSession(page);
    await page.getByTestId('btn-know').click();
    await page.getByTestId('btn-know').click({ force: true }).catch(() => {});
    await page.waitForTimeout(900);
    assert.equal(await count(page), '2 / 10');
    assert.deepEqual(errors, []);
    await context.close();
  });

  // ------------------------------------------------------------------
  await test('7. Полный подход на мобильном: итоги, «Ещё подход», статистика и персистентность', async () => {
    const { context, page, errors } = await openPage({ mobile: true, viewport: { width: 390, height: 844 } });
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await chooseSize(page, 10);
    await startSession(page);
    const firstWords = [];
    for (let i = 0; i < 10; i++) {
      firstWords.push(await frontWord(page));
      await page.getByTestId('btn-know').click();
      await page.waitForTimeout(520);
    }
    // Итоги
    await page.getByTestId('summary-list').waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(await page.locator('[data-testid="summary-list"] li').count(), 10);
    assert.match(await page.locator('.summary-title').innerText(), /Чисто!/);
    assert.match(await page.locator('.summary .ring').getAttribute('aria-label'), /Знаю 10 из 10/);
    assert.match(await page.locator('.summary-stats').innerText(), /\+100/);
    assert.match(await page.locator('.summary-stats').innerText(), /1\s+день подряд/);
    assert.equal(await page.getByTestId('summary-retry').count(), 0);

    // «Ещё подход» — новая порция из 10 других слов
    await page.getByTestId('summary-again').click();
    await waitCount(page, '1 / 10');
    assert.ok(!firstWords.includes(await frontWord(page)), 'новый подход должен начаться со свежих слов');
    // Выход из подхода
    await page.getByRole('button', { name: 'Выйти из подхода' }).click();
    await page.getByTestId('start-session').waitFor({ state: 'visible' });

    // Хаб: прогресс за сегодня
    const hubStats = await page.locator('.hub-stats').innerText();
    assert.match(hubStats, /10\s+в процессе/);
    assert.match(await page.locator('.hub-goal .ring').getAttribute('aria-label'), /10 из 20/);
    assert.match(await page.locator('.hub-streak').innerText(), /1\s+день/);

    // Перезагрузка — прогресс сохранился
    await page.reload({ waitUntil: 'networkidle' });
    const hubStats2 = await page.locator('.hub-stats').innerText();
    assert.match(hubStats2, /10\s+в процессе/);
    assert.match(await page.locator('.hub-goal .ring').getAttribute('aria-label'), /10 из 20/);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('lexi.progress.v1')));
    assert.equal(Object.keys(stored.cards).length, 10);
    assert.equal(stored.days[Object.keys(stored.days)[0]].reviewed, 10);
    assert.deepEqual(errors, []);
    await context.close();
  });

  // ------------------------------------------------------------------
  await test('8. Трудные слова: «Повторить трудные» запускает подход только с ними', async () => {
    const { context, page, errors } = await openPage();
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await chooseSize(page, 10);
    await startSession(page);
    const hardWord = await frontWord(page);
    await page.getByTestId('btn-learn').click();
    await waitCount(page, '2 / 11');
    for (let i = 0; i < 10; i++) {
      await page.getByTestId('btn-know').click();
      await page.waitForTimeout(520);
    }
    await page.getByTestId('summary-list').waitFor({ state: 'visible', timeout: 5000 });
    assert.match(await page.locator('.summary-title').innerText(), /Блестящий подход/);
    assert.match(await page.locator('.summary .ring').getAttribute('aria-label'), /Знаю 9 из 10/);
    assert.equal(await page.locator('.summary-row--learn').count(), 1);
    assert.equal((await page.locator('.summary-row--learn .summary-row-words b').innerText()).trim(), hardWord);
    assert.match(await page.getByTestId('summary-retry').innerText(), /Повторить трудные\s+·\s+1/);

    await page.getByTestId('summary-retry').click();
    await waitCount(page, '1 / 1');
    assert.equal(await frontWord(page), hardWord);
    await page.getByTestId('btn-know').click();
    await page.getByTestId('summary-list').waitFor({ state: 'visible', timeout: 5000 });
    assert.match(await page.locator('.summary .ring').getAttribute('aria-label'), /Знаю 1 из 1/);
    assert.equal(await page.getByTestId('summary-retry').count(), 0);
    await page.locator('.summary-home').click();
    await page.getByTestId('start-session').waitFor({ state: 'visible' });
    assert.match(await page.locator('.hub-stats').innerText(), /10\s+в процессе/);
    assert.deepEqual(errors, []);
    await context.close();
  });

  // ------------------------------------------------------------------
  await test('9. Направление RU → EN: на лицевой стороне русское слово, ответ с IPA на обороте', async () => {
    const { context, page, errors } = await openPage({ settings: { direction: 'ru-en', cardMode: 'quiz' } });
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await chooseSize(page, 10);
    await startSession(page);
    assert.match(await page.locator('.card-slot .card-prompt').innerText(), /Переведи на английский/);
    const prompt = await frontWord(page);
    assert.match(prompt, /[А-Яа-яЁё]/, 'на лицевой стороне должно быть русское слово: ' + prompt);
    assert.equal(await page.locator('.card-slot .card-ipa').count(), 0);
    await page.getByTestId('btn-flip').click();
    await page.waitForTimeout(750);
    const answer = (await page.locator('.card-slot [data-testid="card-translation"]').innerText()).trim();
    assert.match(answer, /[A-Za-z]/, 'на обороте должен быть английский ответ: ' + answer);
    assert.ok((await page.locator('.card-slot .card-ipa').innerText()).includes('/'));
    // Пример есть у ~80% слов; если он есть — проверяем, что непустой
    if ((await page.locator('.card-slot .card-example-en').count()) > 0) {
      assert.ok((await page.locator('.card-slot .card-example-en').innerText()).length > 5);
      assert.ok((await page.locator('.card-slot .card-example-ru').innerText()).length > 5);
    }
    await page.getByTestId('btn-know').click();
    await waitCount(page, '2 / 10');
    assert.deepEqual(errors, []);
    await context.close();
  });

  // ------------------------------------------------------------------
  await test('10. Словарь: поиск по EN/RU, раскрытие карточки, фильтр темы, пустой результат', async () => {
    const { context, page, errors } = await openPage();
    await page.goto(BASE + '/?tab=dictionary', { waitUntil: 'networkidle' });
    await page.getByTestId('dict-list').waitFor({ state: 'visible' });
    assert.equal(await page.getByTestId('nav-dictionary').getAttribute('aria-current'), 'page', 'ярлык /?tab=dictionary открывает словарь');
    const shortcuts = await page.evaluate(async () => {
      const res = await fetch('/manifest.webmanifest');
      return (await res.json()).shortcuts?.length ?? 0;
    });
    assert.equal(shortcuts, 3, 'в манифесте три ярлыка');
    assert.equal(await page.locator('.dict-item').count(), 60, 'первая страница словаря — 60 слов');
    assert.match(await page.locator('.dict-meta').innerText(), /Все слова:\s*5\s*040/);
    assert.match(await page.getByRole('button', { name: /Показать ещё/ }).innerText(), /4980/);

    await page.getByTestId('dict-search').fill('advice');
    await page.waitForTimeout(250);
    assert.match(await page.locator('.dict-meta').innerText(), /Найдено: \d+ слов/);
    assert.ok((await page.locator('.dict-en').allInnerTexts()).includes('advice'));
    const adviceItem = page.locator('.dict-item').filter({ has: page.locator('.dict-en', { hasText: /^advice$/ }) }).first();
    await adviceItem.locator('.dict-row').click();
    await adviceItem.locator('.dict-body').waitFor({ state: 'visible' });
    assert.equal(await adviceItem.locator('.dict-row').getAttribute('aria-expanded'), 'true');
    assert.equal((await page.locator('.dict-item.is-open .dict-en').innerText()).trim(), 'advice');
    assert.match(await page.locator('.dict-example-en').innerText(), /advice/i);
    assert.equal(await page.locator('.dict-pos').innerText(), 'существительное');
    assert.ok((await page.locator('.dict-ipa').innerText()).includes('/'));
    assert.ok((await page.locator('.dict-alt').innerText()).includes('рекомендация'));
    assert.match(await page.locator('.dict-hint').innerText(), /Неисчисляемое/);
    await page.locator('.dict-speak').waitFor({ state: 'visible' });

    // Поиск по русскому слову
    await page.getByTestId('dict-search').fill('рекомендация');
    await page.waitForTimeout(250);
    assert.ok((await page.locator('.dict-en').allInnerTexts()).includes('advice'));

    // Пустой результат
    await page.getByTestId('dict-search').fill('zzzqqq');
    await page.waitForTimeout(250);
    await page.locator('.empty').waitFor({ state: 'visible' });
    assert.match(await page.locator('.empty-title').innerText(), /Ничего не нашлось/);
    await page.getByRole('button', { name: 'Сбросить фильтры' }).click();
    await page.waitForTimeout(250);
    assert.equal(await page.getByTestId('dict-search').inputValue(), '');
    assert.equal(await page.locator('.dict-item').count(), 60);

    // Фильтр по теме
    await page.locator('.dict-controls .topic-chip', { hasText: 'Еда' }).click();
    await page.waitForTimeout(250);
    assert.match(await page.locator('.dict-meta').innerText(), /Найдено: 420 слов/);
    assert.equal(await page.locator('.dict-item').count(), 60, 'в теме 420 слов, на странице — первые 60');
    assert.deepEqual(errors, []);
    await context.close();
  });

  // ------------------------------------------------------------------
  await test('11. Настройки: тема, переключатели, экспорт, сброс и импорт прогресса', async () => {
    const { context, page, errors } = await openPage();
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await page.getByTestId('nav-settings').click();
    await page.locator('.settings-screen').waitFor({ state: 'visible' });

    // Тема
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    await page.locator('.theme-seg .seg-btn', { hasText: 'Светлая' }).click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light');
    await page.locator('.theme-seg .seg-btn', { hasText: 'Тёмная' }).click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');

    // Цель и переключатель
    await page.locator('.seg[aria-label="Дневная цель"] .seg-btn', { hasText: '30' }).click();
    const speakSwitch = page.locator('.switch[aria-label="Автопроизношение"]');
    assert.equal(await speakSwitch.getAttribute('aria-checked'), 'false');
    await speakSwitch.click();
    assert.equal(await speakSwitch.getAttribute('aria-checked'), 'true');

    // Перезагрузка — настройки сохранились
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByTestId('nav-settings').click();
    await page.locator('.settings-screen').waitFor({ state: 'visible' });
    assert.equal(await page.locator('.switch[aria-label="Автопроизношение"]').getAttribute('aria-checked'), 'true');
    assert.equal(await page.locator('.seg[aria-label="Дневная цель"] .seg-btn.is-active').innerText(), '30');
    assert.equal(await page.locator('.theme-seg .seg-btn.is-active').innerText(), 'Тёмная');

    // Немного прогресса: 2 свайпа «Знаю»
    await page.getByTestId('nav-study').click();
    await startSession(page);
    await clickAndWaitCount(page, 'btn-know', '2 / 20');
    await clickAndWaitCount(page, 'btn-know', '3 / 20');
    await page.getByRole('button', { name: 'Выйти из подхода' }).click();

    // Экспорт
    await page.getByTestId('nav-settings').click();
    await page.locator('.settings-screen').waitFor({ state: 'visible' });
    const exportBtn = page.locator('.set-row', { hasText: 'Экспорт прогресса' }).getByRole('button');
    const [download] = await Promise.all([page.waitForEvent('download'), exportBtn.click()]);
    const exportPath = join(tmpDir, 'backup.json');
    await download.saveAs(exportPath);
    assert.match(download.suggestedFilename(), /^lexi-progress-\d{4}-\d{2}-\d{2}\.json$/);
    const backup = JSON.parse(readFileSync(exportPath, 'utf8'));
    assert.equal(backup.app, 'lexi');
    assert.equal(Object.keys(backup.progress.cards).length, 2);
    assert.equal(backup.progress.settings.dailyGoal, 30);

    // Сброс
    await page.locator('.set-row', { hasText: 'Сбросить прогресс' }).getByRole('button', { name: 'Сбросить' }).click();
    await page.getByTestId('confirm-reset').click();
    await page.locator('.toast').waitFor({ state: 'visible' });
    assert.match(await page.locator('.toast').innerText(), /Прогресс сброшен/);
    await page.getByTestId('nav-progress').click();
    await page.locator('.progress-screen').waitFor({ state: 'visible' });
    assert.match(await page.locator('.stat-card').first().locator('.stat-value').innerText(), /^0\b/);
    assert.match(await page.locator('.stat-card').nth(3).locator('.stat-value').innerText(), /^0\b/);

    // Настройки после сброса сохранились
    await page.getByTestId('nav-settings').click();
    assert.equal(await page.locator('.switch[aria-label="Автопроизношение"]').getAttribute('aria-checked'), 'true');
    assert.equal(await page.locator('.theme-seg .seg-btn.is-active').innerText(), 'Тёмная');

    // Импорт
    await page.locator('input[type=file]').setInputFiles(exportPath);
    await page.waitForFunction(
      () => {
        const el = document.querySelector('.toast');
        return el && el.textContent.includes('Прогресс загружен');
      },
      null,
      { timeout: 5000 },
    );
    const restored = await page.evaluate(() => JSON.parse(localStorage.getItem('lexi.progress.v1')));
    assert.equal(Object.keys(restored.cards).length, 2);
    await page.getByTestId('nav-progress').click();
    assert.match(await page.locator('.stat-card').nth(1).locator('.stat-value').innerText(), /100%/);
    assert.match(await page.locator('.stat-card').nth(3).locator('.stat-value').innerText(), /20/);
    assert.deepEqual(errors, []);
    await context.close();
  });

  // ------------------------------------------------------------------
  await test('12. Экран «Прогресс»: показатели, столбцы активности и темы', async () => {
    const { context, page, errors } = await openPage();
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await chooseSize(page, 10);
    await startSession(page);
    for (let i = 0; i < 10; i++) {
      await page.getByTestId('btn-know').click();
      await page.waitForTimeout(500);
    }
    await page.getByTestId('summary-list').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('.summary-home').click();
    await page.getByTestId('nav-progress').click();
    await page.locator('.progress-screen').waitFor({ state: 'visible' });
    const cards = await page.locator('.stat-card').allInnerTexts();
    assert.match(cards[0], /0\s*\/\s*5040/);
    assert.match(cards[1], /100%/);
    assert.match(cards[2], /1\s+день/);
    assert.match(cards[3], /100\s*XP/);
    assert.equal(await page.locator('.chart-col').count(), 14);
    assert.match(await page.locator('.chart-col.is-today .chart-val').innerText(), /10/);
    assert.ok(await page.locator('.chart-col.is-today').evaluate((el) => el.classList.contains('has-data')));
    assert.equal(await page.locator('.topic-progress-row').count(), 12);
    const counts = await page.locator('.topic-progress-count').allInnerTexts();
    assert.ok(counts.some((t) => /\/420/.test(t)));
    assert.match(await page.locator('.topic-progress-count').first().innerText(), /0\s*\/\s*420/);
    assert.deepEqual(errors, []);
    await context.close();
  });

  // ------------------------------------------------------------------
  await test('13. PWA: манифест, service worker и работа офлайн', async () => {
    const { context, page, errors } = await openPage();
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');
    assert.equal(manifestHref, '/manifest.webmanifest');
    const manifest = await (await fetch(BASE + '/manifest.webmanifest')).json();
    assert.equal(manifest.short_name, 'Lexi');
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.icons.length, 3);
    assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'));
    for (const icon of manifest.icons) {
      const res = await fetch(BASE + icon.src);
      assert.equal(res.status, 200, 'иконка недоступна: ' + icon.src);
    }
    const swRes = await fetch(BASE + '/sw.js');
    assert.equal(swRes.status, 200);
    const swText = await swRes.text();
    assert.ok(!swText.includes('__PRECACHE__') && !swText.includes('__VERSION__'), 'sw.js должен быть собран с precache-списком и версией');
    assert.match(swText, /\/assets\/index-[A-Za-z0-9_-]+\.js/);
    assert.match(swText, /const VERSION = 'lexi-[0-9a-f]{10}'/);
    assert.equal((await fetch(BASE + '/favicon.svg')).status, 200);

    // Первый визит: SW устанавливается, сам кладёт все ассеты в precache и забирает страницу под управление.
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 8000 });

    // Сразу уходим в офлайн — без второго онлайн-визита приложение обязано открыться.
    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('.brand').first().waitFor({ state: 'visible', timeout: 8000 });
    assert.match(await page.title(), /Lexi/);
    await startSession(page);
    await page.getByTestId('btn-know').click();
    await waitCount(page, '2 / 20');
    await context.setOffline(false);
    assert.deepEqual(errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|Failed to load resource/i.test(e)), []);
    await context.close();
  });

  // ------------------------------------------------------------------
  await test('14. Адаптивность: нет горизонтальной прокрутки на 390, 360 и 1440 px', async () => {
    for (const vp of [
      { width: 390, height: 844, mobile: true },
      { width: 360, height: 740, mobile: true },
      { width: 1440, height: 900, mobile: false },
    ]) {
      const { context, page, errors } = await openPage({ mobile: vp.mobile, viewport: { width: vp.width, height: vp.height } });
      await page.goto(BASE + '/', { waitUntil: 'networkidle' });
      const overflow = async (label) => {
        const res = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
        assert.ok(res.sw <= res.cw + 1, `горизонтальный оверфлоу на ${vp.width}px (${label}): ${res.sw} > ${res.cw}`);
      };
      await overflow('хаб');
      // Кнопка старта доступна
      await page.getByTestId('start-session').scrollIntoViewIfNeeded();
      const startBox = await page.getByTestId('start-session').boundingBox();
      assert.ok(startBox && startBox.x >= 0 && startBox.x + startBox.width <= vp.width, 'кнопка старта выходит за экран на ' + vp.width);
      if (vp.mobile) {
        await startSession(page);
        await overflow('сессия');
        const box = await page.locator('[data-testid="swipe-card"]').boundingBox();
        assert.ok(box && box.x >= -1 && box.x + box.width <= vp.width + 1, 'карточка выходит за экран на ' + vp.width);
        const knowBox = await page.getByTestId('btn-know').boundingBox();
        assert.ok(knowBox && knowBox.y + knowBox.height <= vp.height, 'кнопки действий не помещаются по высоте на ' + vp.height);
        await page.getByRole('button', { name: 'Выйти из подхода' }).click();
        await page.getByTestId('dock-dictionary').click();
        await page.locator('.dictionary').waitFor({ state: 'visible' });
        await overflow('словарь');
        await page.getByTestId('dock-progress').click();
        await page.locator('.progress-screen').waitFor({ state: 'visible' });
        await overflow('прогресс');
        await page.getByTestId('dock-settings').click();
        await page.locator('.settings-screen').waitFor({ state: 'visible' });
        await overflow('настройки');
      } else {
        for (const id of ['dictionary', 'progress', 'settings']) {
          await page.getByTestId(`nav-${id}`).click();
          await overflow(id);
        }
      }
      assert.deepEqual(errors, []);
      await context.close();
    }
  });

  // ------------------------------------------------------------------
  await test('15. Отмена во время полёта карточки игнорируется и не портит прогресс', async () => {
    const { context, page, errors } = await openPage();
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await chooseSize(page, 10);
    await startSession(page);
    const words = [];
    words.push(await frontWord(page));
    await page.getByTestId('btn-know').click();
    await waitCount(page, '2 / 10');

    words.push(await frontWord(page));
    await page.getByTestId('btn-know').click();
    await page.waitForTimeout(60);
    // Пока карточка в полёте, отмена недоступна — ни кнопкой, ни клавишей Z
    assert.equal(await page.locator('.session-undo').isDisabled(), true, 'кнопка отмены должна блокироваться во время полёта');
    await page.keyboard.press('z');
    await page.evaluate(() => document.querySelector('.session-undo')?.click());
    await page.waitForTimeout(900);

    assert.equal(await count(page), '3 / 10', 'оба свайпа должны засчитаться ровно по одному разу');
    words.push(await frontWord(page));
    assert.equal(new Set(words).size, 3, 'после двух свайпов идут три разных слова: ' + words.join(', '));
    let stored = await page.evaluate(() => JSON.parse(localStorage.getItem('lexi.progress.v1')));
    assert.equal(Object.keys(stored.cards).length, 2);
    assert.equal(stored.days[Object.keys(stored.days)[0]].reviewed, 2);

    // Когда карточка уже не в полёте, отмена работает штатно и возвращает второе слово
    await page.keyboard.press('z');
    await waitCount(page, '2 / 10');
    await page.waitForTimeout(250);
    assert.equal(await frontWord(page), words[1]);
    stored = await page.evaluate(() => JSON.parse(localStorage.getItem('lexi.progress.v1')));
    assert.equal(Object.keys(stored.cards).length, 1);
    assert.deepEqual(errors, []);
    await context.close();
  });

  // ------------------------------------------------------------------
  await test('16. Короткие экраны: подход открывается с верха и целиком помещается (320×568, 360×640, 375×667)', async () => {
    for (const vp of [
      { width: 320, height: 568 },
      { width: 360, height: 640 },
      { width: 375, height: 667 },
    ]) {
      const { context, page, errors } = await openPage({ mobile: true, viewport: vp, settings: { cardMode: 'quiz' } });
      await page.goto(BASE + '/', { waitUntil: 'networkidle' });
      const startBtn = page.getByTestId('start-session');
      await startBtn.scrollIntoViewIfNeeded();
      await startBtn.click();
      await page.locator('[data-testid="swipe-card"]').waitFor({ state: 'visible' });
      await page.waitForTimeout(650);
      const m = await page.evaluate(() => {
        const rect = (sel) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { top: b.top, bottom: b.bottom, left: b.left, right: b.right };
        };
        return {
          scrollY: window.scrollY,
          vh: window.innerHeight,
          vw: window.innerWidth,
          docH: document.documentElement.scrollHeight,
          head: rect('.session-head'),
          card: rect('[data-testid="swipe-card"]'),
          know: rect('[data-testid="btn-know"]'),
          learn: rect('[data-testid="btn-learn"]'),
        };
      });
      const tag = `${vp.width}×${vp.height}`;
      assert.ok(m.scrollY <= 1, `${tag}: подход открылся прокрученным (scrollY=${m.scrollY})`);
      assert.ok(m.head && m.head.top >= 0, `${tag}: шапка подхода за верхней границей (${m.head && m.head.top})`);
      assert.ok(m.card && m.card.top >= -1 && m.card.left >= -1 && m.card.right <= m.vw + 1, `${tag}: карточка обрезана`);
      assert.ok(m.know && m.know.bottom <= m.vh + 1, `${tag}: «Знаю» ниже экрана (${m.know && m.know.bottom} > ${m.vh})`);
      assert.ok(m.learn && m.learn.bottom <= m.vh + 1, `${tag}: «Повторить» ниже экрана (${m.learn && m.learn.bottom} > ${m.vh})`);
      // Переворот и действия остаются доступны
      await page.getByTestId('btn-flip').click();
      await page.waitForTimeout(750);
      assert.equal(await page.locator('.card-inner').getAttribute('data-face'), 'back');
      await page.getByTestId('btn-know').click();
      await waitCount(page, '2 / 20');
      assert.deepEqual(errors, []);
      await context.close();
    }
  });

  // ------------------------------------------------------------------
  await test('17. Доступность (axe-core): нет нарушений WCAG A/AA и best-practice на ключевых экранах', async () => {
    const require = createRequire(import.meta.url);
    const axePath = require.resolve('axe-core/axe.min.js');
    const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'];
    const audit = async (page) => {
      // Ждём завершения screen-enter/fadeUp, иначе axe видит полупрозрачные цвета анимации.
      await page.waitForTimeout(650);
      await page.addScriptTag({ path: axePath });
      const res = await page.evaluate(
        async (t) => await window.axe.run(document, { runOnly: { type: 'tag', values: t } }),
        tags,
      );
      return res.violations.map((v) => `${v.id} (${v.nodes.length})`);
    };

    // Онбординг: свежий пользователь, фокус на заголовке и заперт внутри модалки
    {
      const { context, page } = await openPage({
        mobile: true,
        viewport: { width: 390, height: 844 },
        theme: 'light',
        seed: false,
      });
      await page.goto(BASE + '/', { waitUntil: 'networkidle' });
      await page.locator('.onboarding').waitFor({ state: 'visible' });
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'onboarding-title', 'фокус при открытии онбординга — на заголовке');
      for (let i = 0; i < 14; i++) {
        await page.keyboard.press('Tab');
        const inside = await page.evaluate(() => !!document.activeElement?.closest('.onboarding'));
        assert.ok(inside, 'фокус вышел за пределы онбординга на шаге ' + i);
      }
      await page.keyboard.press('Shift+Tab');
      assert.ok(await page.evaluate(() => !!document.activeElement?.closest('.onboarding')));
      assert.deepEqual(await audit(page), [], 'axe: онбординг');
      await context.close();
    }

    // Основные экраны (тёмная тема, десктоп); сессия — в режиме «без перевода», чтобы проверить и переворот
    {
      const { context, page, errors } = await openPage({ settings: { cardMode: 'quiz' } });
      await page.goto(BASE + '/', { waitUntil: 'networkidle' });
      assert.deepEqual(await audit(page), [], 'axe: хаб');

      await page.getByTestId('nav-dictionary').click();
      await page.locator('.dict-row').first().waitFor({ state: 'visible' });
      await page.locator('.dict-row').first().click();
      await page.waitForTimeout(500);
      assert.deepEqual(await audit(page), [], 'axe: словарь');

      await page.getByTestId('nav-progress').click();
      await page.locator('.progress-screen').waitFor({ state: 'visible' });
      assert.deepEqual(await audit(page), [], 'axe: прогресс');

      await page.getByTestId('nav-settings').click();
      await page.locator('.settings-screen').waitFor({ state: 'visible' });
      await page.locator('.set-row', { hasText: 'Сбросить прогресс' }).getByRole('button', { name: 'Сбросить' }).click();
      assert.equal(
        await page.evaluate(() => document.activeElement?.getAttribute('data-testid')),
        'confirm-reset',
        'фокус должен перейти на подтверждение сброса',
      );
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.confirm-box').count(), 0, 'Escape отменяет сброс');
      assert.match(await page.evaluate(() => document.activeElement?.textContent || ''), /Сбросить/);
      assert.deepEqual(await audit(page), [], 'axe: настройки');

      await page.getByTestId('nav-study').click();
      await chooseSize(page, 10);
      await startSession(page);
      await page.waitForTimeout(600);
      assert.deepEqual(await audit(page), [], 'axe: сессия');
      // На лицевой стороне quiz-карточки кнопок нет; после переворота доступна только кнопка озвучки
      const frontButtons = await page.locator('.swipe-card button').count();
      assert.equal(frontButtons, 0, 'на лицевой стороне quiz-карточки не должно быть фокусируемых кнопок');
      await page.getByTestId('btn-flip').click();
      await page.waitForTimeout(800);
      assert.equal(await page.locator('.swipe-card button').count(), 1, 'на обороте должна быть одна кнопка озвучки');
      assert.deepEqual(await audit(page), [], 'axe: перевёрнутая карточка');
      await page.getByTestId('btn-flip').click();
      await page.waitForTimeout(700);
      for (let i = 0; i < 10; i++) {
        await page.getByTestId('btn-know').click();
        await page.waitForTimeout(500);
      }
      await page.getByTestId('summary-list').waitFor({ state: 'visible', timeout: 5000 });
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'summary-title', 'фокус после подхода — на заголовке итогов');
      assert.deepEqual(await audit(page), [], 'axe: итоги');
      assert.deepEqual(errors, []);
      await context.close();
    }
  });

  // ------------------------------------------------------------------
  await test('18. Карточка по умолчанию — с переводом сразу; режим «без перевода» переключается в хабе и настройках', async () => {
    const { context, page, errors } = await openPage();
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await page.getByTestId('start-session').waitFor({ state: 'visible' });
    assert.equal(await page.getByTestId('cardmode-visible').getAttribute('aria-pressed'), 'true', 'по умолчанию выбраны карточки с переводом');
    await chooseSize(page, 10);
    await startSession(page);

    // Перевод, пример и часть речи видны сразу, без нажатий
    assert.equal(await page.locator('.card-slot [data-testid="card-translation"]').isVisible(), true);
    const tr = (await page.locator('.card-slot [data-testid="card-translation"]').innerText()).trim();
    assert.ok(tr.length > 0, 'перевод должен быть непустым');
    assert.equal(await page.getByTestId('btn-flip').count(), 0, 'кнопка «Перевод» не нужна в режиме с переводом');
    assert.ok((await page.locator('.card-slot .card-pos').innerText()).length > 2);
    if ((await page.locator('.card-slot .card-example-en').count()) > 0) {
      assert.ok((await page.locator('.card-slot .card-example-ru').innerText()).length > 5);
    }
    // Тап по карточке в этом режиме ничего не прячет и не переворачивает
    const box = await page.locator('[data-testid="swipe-card"]').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(500);
    assert.equal(await page.locator('.card-inner').getAttribute('data-face'), 'front');
    assert.equal((await page.locator('.card-slot [data-testid="card-translation"]').innerText()).trim(), tr);
    // Свайп работает как обычно
    await page.getByTestId('btn-know').click();
    await waitCount(page, '2 / 10');
    await page.getByRole('button', { name: 'Выйти из подхода' }).click();

    // Переключаем в хабе на «Без перевода»
    await page.getByTestId('cardmode-quiz').click();
    assert.equal(await page.getByTestId('cardmode-quiz').getAttribute('aria-pressed'), 'true');
    await startSession(page);
    assert.equal(await page.locator('.card-slot [data-testid="card-translation"]').count(), 0, 'в режиме без перевода перевод скрыт');
    assert.equal(await page.getByTestId('btn-flip').count(), 1);
    await page.getByTestId('btn-flip').click();
    await page.waitForTimeout(600);
    assert.equal(await page.locator('.card-inner').getAttribute('data-face'), 'back');
    assert.equal(await page.locator('.card-slot [data-testid="card-translation"]').isVisible(), true, 'после нажатия перевод открывается');
    await page.getByRole('button', { name: 'Выйти из подхода' }).click();

    // И в настройках: режим сохраняется после перезагрузки
    await page.getByTestId('nav-settings').click();
    await page.locator('.settings-screen').waitFor({ state: 'visible' });
    assert.equal(await page.getByTestId('settings-cardmode-quiz').getAttribute('aria-pressed'), 'true');
    await page.getByTestId('settings-cardmode-visible').click();
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByTestId('nav-settings').click();
    assert.equal(await page.getByTestId('settings-cardmode-visible').getAttribute('aria-pressed'), 'true');
    assert.deepEqual(errors, []);
    await context.close();
  });

  // ------------------------------------------------------------------
  await test('19. Подсказка-жест на карточке показывается только в первом уроке', async () => {
    const { context, page, errors } = await openPage();
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await chooseSize(page, 10);
    await startSession(page);

    // Первый урок: подсказка внизу карточки есть
    const foot = page.locator('.card-slot .card-foot');
    assert.equal(await foot.count(), 1);
    assert.match(await foot.innerText(), /Вправо — знаю, влево — повторить/);

    // После первого свайпа в рамках первого урока подсказка ещё остаётся до конца подхода
    await clickAndWaitCount(page, 'btn-know', '2 / 10');
    assert.equal(await page.locator('.card-slot .card-foot').count(), 1, 'в первом уроке подсказка остаётся до конца подхода');

    // Выходим (сделав свайп) и начинаем новый подход — подсказки больше нет
    await page.getByRole('button', { name: 'Выйти из подхода' }).click();
    await page.getByTestId('start-session').waitFor({ state: 'visible' });
    await startSession(page);
    assert.equal(await page.locator('.card-slot .card-foot').count(), 0, 'после первого урока подсказка не показывается');
    await page.getByRole('button', { name: 'Выйти из подхода' }).click();

    // Сохраняется после перезагрузки
    await page.reload({ waitUntil: 'networkidle' });
    await startSession(page);
    assert.equal(await page.locator('.card-slot .card-foot').count(), 0);
    await page.getByRole('button', { name: 'Выйти из подхода' }).click();

    // В режиме «без перевода» на обороте подсказки тоже нет
    await page.getByTestId('cardmode-quiz').click();
    await startSession(page);
    assert.equal(await page.locator('.card-slot .card-foot').count(), 0);
    await page.getByTestId('btn-flip').click();
    await page.waitForTimeout(600);
    assert.equal(await page.locator('.card-slot .card-foot').count(), 0);
    assert.equal(
      await page.evaluate(() => JSON.parse(localStorage.getItem('lexi.progress.v1')).settings.firstLessonDone),
      true,
    );
    assert.deepEqual(errors, []);
    await context.close();
  });

  // ------------------------------------------------------------------
  await test('20. Форматы 2.0: тест с вариантами, печать по памяти, аудирование и микс', async () => {
    // Тест: 4 варианта, клик фиксирует ответ и переводит к следующему заданию.
    {
      const { context, page, errors } = await openPage({ settings: { sessionFormat: 'choice' } });
      await page.goto(BASE + '/', { waitUntil: 'networkidle' });
      await page.getByTestId('start-session').scrollIntoViewIfNeeded();
      await page.getByTestId('start-session').click();
      await page.locator('[data-testid="exercise-stage"][data-format="choice"]').waitFor({ state: 'visible' });
      assert.equal(await page.getByTestId('choice-option').count(), 4, 'в тесте должно быть 4 варианта');
      const prompt = (await page.locator('#exercise-title').innerText()).trim();
      assert.ok(prompt.length > 0);
      await page.getByTestId('choice-option').first().click();
      await page.waitForFunction(
        () => {
          const el = document.querySelector('.exercise-continue');
          const good = document.querySelector('.exercise-result--good');
          return Boolean(el || good);
        },
        null,
        { timeout: 4000 },
      );
      // Если ответ оказался неверным — дожидаемся перехода по кнопке «Дальше».
      if (await page.getByTestId('exercise-continue').count()) await page.getByTestId('exercise-continue').click();
      await waitSecondCard(page);
      await page.getByRole('button', { name: 'Выйти из подхода' }).click();
      assert.deepEqual(errors, []);
      await context.close();
    }

    // Печать: неверный ответ показывает правильный и не пропускает без подтверждения.
    {
      const { context, page, errors } = await openPage({ settings: { sessionFormat: 'typing' } });
      await page.goto(BASE + '/', { waitUntil: 'networkidle' });
      await page.getByTestId('start-session').scrollIntoViewIfNeeded();
      await page.getByTestId('start-session').click();
      await page.locator('[data-testid="exercise-stage"][data-format="typing"]').waitFor({ state: 'visible' });
      assert.ok((await page.locator('#exercise-title').innerText()).trim().length > 0);
      // Фокус сразу в поле ввода: можно печатать без клика мышью (и на телефоне открывается клавиатура).
      await page.keyboard.type('abc');
      assert.equal(await page.getByTestId('typing-input').inputValue(), 'abc', 'ввод с клавиатуры попадает в поле без клика');
      assert.equal(await page.getByTestId('typing-submit').isDisabled(), false);
      await page.getByTestId('typing-input').fill('');
      assert.equal(await page.getByTestId('typing-submit').isDisabled(), true, 'пустой ответ отправить нельзя');
      await page.getByTestId('typing-input').fill('zzzzzzqqq');
      await page.getByTestId('typing-submit').click();
      await page.getByTestId('typing-feedback').waitFor({ state: 'visible' });
      assert.match(await page.getByTestId('typing-feedback').innerText(), /Правильный ответ/);
      assert.equal((await count(page)).trim(), '1 / 20', 'после неверного ответа карточка ждёт подтверждения');
      await page.getByTestId('typing-next').click();
      await waitSecondCard(page);
      await page.getByRole('button', { name: 'Выйти из подхода' }).click();
      assert.deepEqual(errors, []);
      await context.close();
    }

    // Аудирование: кнопка повтора и 4 варианта перевода.
    {
      const { context, page, errors } = await openPage({ settings: { sessionFormat: 'listening' } });
      await page.goto(BASE + '/', { waitUntil: 'networkidle' });
      await page.getByTestId('start-session').scrollIntoViewIfNeeded();
      await page.getByTestId('start-session').click();
      await page.locator('[data-testid="exercise-stage"][data-format="listening"]').waitFor({ state: 'visible' });
      await page.getByTestId('listen-replay').waitFor({ state: 'visible' });
      assert.equal(await page.getByTestId('choice-option').count(), 4, 'в аудировании 4 варианта перевода');
      assert.equal((await page.getByTestId('listen-hint').innerText()).trim(), 'Подсказка — транскрипция', 'до ответа транскрипция скрыта');
      await page.getByTestId('listen-hint').click();
      assert.match(await page.getByTestId('listen-hint').innerText(), /\//, 'подсказка открывает транскрипцию');
      await page.getByTestId('choice-option').nth(1).click();
      await page.waitForFunction(
        () => Boolean(document.querySelector('.exercise-continue') || document.querySelector('.exercise-result--good')),
        null,
        { timeout: 4000 },
      );
      if (await page.getByTestId('exercise-continue').count()) await page.getByTestId('exercise-continue').click();
      await waitSecondCard(page);
      await page.getByRole('button', { name: 'Выйти из подхода' }).click();
      assert.deepEqual(errors, []);
      await context.close();
    }

    // Микс: первое задание — карточка, формат переключается сам.
    {
      const { context, page, errors } = await openPage({ settings: { sessionFormat: 'mixed' } });
      await page.goto(BASE + '/', { waitUntil: 'networkidle' });
      await startSession(page);
      await page.getByTestId('btn-know').click();
      await page.locator('[data-testid="exercise-stage"][data-format="choice"]').waitFor({ state: 'visible', timeout: 4000 });
      await page.getByRole('button', { name: 'Выйти из подхода' }).click();
      assert.deepEqual(errors, []);
      await context.close();
    }
  });

  // ------------------------------------------------------------------
  await test('21. Словарь 2.0: поиск по словоформам, избранное и фильтры статуса/уровня', async () => {
    const { context, page, errors } = await openPage();
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await page.getByTestId('nav-dictionary').click();
    await page.getByTestId('dict-list').waitFor({ state: 'visible' });

    // Поиск по форме слова находит базовое слово.
    await page.getByTestId('dict-search').fill('went');
    await page.waitForTimeout(300);
    assert.ok((await page.locator('.dict-en').allInnerTexts()).includes('go'), 'поиск «went» должен находить go');
    await page.getByTestId('dict-search').fill('children');
    await page.waitForTimeout(300);
    assert.ok((await page.locator('.dict-en').allInnerTexts()).includes('child'), 'поиск «children» должен находить child');
    await page.getByTestId('dict-search').fill('');
    await page.waitForTimeout(300);

    // Избранное: звёздочка в строке и фильтр «Избранное».
    const first = page.locator('.dict-item').first();
    const id = await first.locator('.dict-fav').getAttribute('data-testid');
    await first.locator('.dict-fav').click();
    assert.equal(await first.locator('.dict-fav').getAttribute('aria-pressed'), 'true');
    await page.getByTestId('dict-status-favorite').click();
    await page.waitForTimeout(250);
    assert.equal(await page.locator('.dict-item').count(), 1, 'во вкладке избранного одно слово');
    assert.match(await page.locator('.dict-meta').innerText(), /Найдено: 1 слово/);
    const favs = await page.evaluate(() => JSON.parse(localStorage.getItem('lexi.progress.v1')).favorites);
    assert.equal(favs.length, 1);
    assert.ok(await page.locator(`[data-testid="${id}"]`).count());

    // Уровень C1 + сброс фильтров.
    await page.getByTestId('dict-status-all').click();
    await page.getByTestId('dict-level-C1').click();
    await page.waitForTimeout(300);
    const levels = await page.locator('.dict-item .dict-level').allInnerTexts();
    assert.ok(levels.length > 0 && levels.every((l) => l.trim() === 'C1'), 'фильтр уровня оставляет только C1');
    await page.locator('.dict-meta-link', { hasText: 'Сбросить' }).click();
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.dict-item').count(), 60);
    assert.equal(await page.getByTestId('dict-level-all').getAttribute('aria-pressed'), 'true');
    assert.deepEqual(errors, []);
    await context.close();
  });

  // ------------------------------------------------------------------
  await test('22. Хаб 2.0 и прогресс: слабые слова, уровень, достижения и карточка для шеринга', async () => {
    const { context, page, errors } = await openPage();
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await chooseSize(page, 10);
    await startSession(page);
    await page.getByTestId('btn-learn').click();
    await page.waitForTimeout(700);
    await page.getByRole('button', { name: 'Выйти из подхода' }).click();

    // Слабое слово появилось в быстрых колодах и запускается отдельным подходом.
    const weak = page.getByTestId('quick-weak');
    await weak.scrollIntoViewIfNeeded();
    await weak.waitFor({ state: 'visible' });
    assert.match(await weak.innerText(), /Слабые слова/);
    await weak.click();
    await page.locator('[data-testid="swipe-card"]').waitFor({ state: 'visible', timeout: 4000 });
    assert.equal((await count(page)).trim(), '1 / 1', 'быстрая колода запускает подход только из слабых слов');
    await page.getByTestId('btn-know').click();
    await page.getByTestId('summary-list').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('.summary-home').click();

    // Прогресс: уровень, 14 достижений, скачивание PNG-карточки.
    await page.getByTestId('nav-progress').click();
    await page.locator('.progress-screen').waitFor({ state: 'visible' });
    await page.locator('.level-card').waitFor({ state: 'visible' });
    assert.match(await page.locator('.level-card').innerText(), /XP/);
    assert.ok((await page.locator('.ach-card').count()) < 14, 'в свёрнутом виде каталог достижений компактный');
    await page.getByTestId('ach-toggle').click();
    assert.equal(await page.locator('.ach-card').count(), 14, 'в каталоге 14 достижений');
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 15000 }),
      page.getByTestId('share-progress').click(),
    ]);
    assert.match(download.suggestedFilename(), /^lexi-progress-\d{4}-\d{2}-\d{2}\.png$/);
    const pngPath = join(tmpDir, 'share.png');
    await download.saveAs(pngPath);
    assert.ok(readFileSync(pngPath).length > 20000, 'PNG-карточка прогресса не пустая');
    await page.locator('.share-status').waitFor({ state: 'visible' });
    assert.deepEqual(errors, []);
    await context.close();
  });

  // ------------------------------------------------------------------
  await test('23. Мобильный хаб 2.1: главное действие на первом экране, настройки подхода сворачиваются', async () => {
    const { context, page, errors } = await openPage({ mobile: true, viewport: { width: 390, height: 844 } });
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    const start = page.getByTestId('start-session');
    await start.waitFor({ state: 'visible' });
    const box = await start.boundingBox();
    assert.ok(box && box.y + box.height <= 844, 'кнопка «Начать подход» видна на первом экране без прокрутки');
    const toggle = page.getByTestId('setup-toggle');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false', 'настройки подхода по умолчанию свёрнуты');
    assert.equal(await page.locator('.setup-fields').isVisible(), false);
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    await page.getByTestId('format-choice').waitFor({ state: 'visible' });
    assert.equal(await page.locator('.setup-fields').isVisible(), true, 'по нажатию настройки раскрываются');
    await toggle.scrollIntoViewIfNeeded();
    await toggle.click();
    assert.equal(await page.locator('.setup-fields').isVisible(), false, 'повторное нажатие сворачивает настройки');
    assert.deepEqual(errors, []);
    await context.close();
  });

  console.log(`\nИтого: ${passed} из ${results.length} сценариев пройдено.`);
  if (failures.length) {
    console.error('Провалены: ' + failures.map((f) => f.name).join('; '));
    process.exitCode = 1;
  }
}

try {
  await run();
} catch (e) {
  console.error('E2E упал до старта сценариев:', e);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  server.kill();
  rmSync(tmpDir, { recursive: true, force: true });
}
