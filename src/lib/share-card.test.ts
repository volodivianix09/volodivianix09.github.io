import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SHARE_CARD_HEIGHT,
  SHARE_CARD_WIDTH,
  SHARE_RENDER_TIMEOUT_MS,
  SHARE_TOTAL_WORDS,
  formatShareStats,
  groupNumber,
  pluralRu,
  renderShareCard,
  shareOrDownloadPng,
  shareText,
  type ShareCardData,
  type ShareOutcome,
} from './share-card';

const NBSP = '\u00A0';

function makeData(overrides: Partial<ShareCardData> = {}): ShareCardData {
  return {
    levelTitle: 'Уверенный шаг',
    levelNumber: 4,
    xp: 1280,
    mastered: 128,
    learning: 12,
    streak: 7,
    accuracy: 0.756,
    totalWords: 5040,
    dateLabel: '2026-12-29',
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/* ------------------------------------------------------------------ */
/* Заглушки для canvas и DOM                                           */
/* ------------------------------------------------------------------ */

interface CanvasStubOptions {
  hasContext?: boolean;
  toBlob?: 'ok' | 'callback-null' | 'throw' | 'silent';
}

/** Фейковый canvas 2D: принимает любые вызовы рисования и записывает их. */
function stubCanvas(options: CanvasStubOptions = {}) {
  const calls: string[] = [];
  const texts: string[] = [];
  const gradient = { addColorStop: (_offset: number, _color: string): void => {} };
  const base: Record<string, unknown> = {
    measureText: (text: string): { width: number } => ({ width: Array.from(text).length * 14 }),
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    fillText: (text: string) => {
      calls.push('fillText');
      texts.push(text);
    },
  };
  const context = new Proxy(base, {
    get(target, prop) {
      if (typeof prop === 'string' && prop in target) return target[prop as string];
      if (typeof prop === 'string') {
        calls.push(prop);
        const noop = (): void => {};
        target[prop] = noop;
        return noop;
      }
      return undefined;
    },
    set(target, prop, value) {
      if (typeof prop === 'string') target[prop] = value;
      return true;
    },
  });
  const toBlob = vi.fn((callback: (blob: Blob | null) => void, type?: string): void => {
    const mode = options.toBlob ?? 'ok';
    if (mode === 'throw') throw new Error('toBlob упал');
    if (mode === 'silent') return;
    if (mode === 'callback-null') {
      callback(null);
      return;
    }
    callback(new Blob(['png'], { type: type ?? 'image/png' }));
  });
  const canvas = {
    width: 0,
    height: 0,
    getContext: (kind: string) => (kind === '2d' && options.hasContext !== false ? context : null),
    toBlob,
  };
  vi.stubGlobal('document', {
    createElement: (tag: string) => (tag === 'canvas' ? canvas : null),
  });
  return { canvas: canvas as unknown as HTMLCanvasElement, calls, texts, toBlob };
}

/** Заглушка DOM для скачивания через <a download>: ссылка, body и URL blob-ссылок. */
function stubDownloadDom(options: { clickError?: Error; createElementFails?: boolean } = {}) {
  const click = vi.fn<() => void>(() => {
    if (options.clickError) throw options.clickError;
  });
  const remove = vi.fn<() => void>();
  const link = { href: '', download: '', rel: '', style: {} as Record<string, string>, click, remove };
  const appendChild = vi.fn((_node: unknown) => {});
  const removeChild = vi.fn((_node: unknown) => {});
  const body = { appendChild, removeChild };
  const createElement = vi.fn((tag: string): typeof link | null => {
    if (options.createElementFails) throw new Error('DOM недоступен');
    return tag === 'a' ? link : null;
  });
  vi.stubGlobal('document', { createElement, body, documentElement: body });
  const createObjectURL = vi.fn((_blob: Blob) => 'blob:lexi-card');
  const revokeObjectURL = vi.fn((_url: string) => {});
  vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
  return { link, body, appendChild, removeChild, createElement, createObjectURL, revokeObjectURL };
}

/* ------------------------------------------------------------------ */
/* formatShareStats                                                    */
/* ------------------------------------------------------------------ */

describe('formatShareStats', () => {
  it('форматирует обычные показатели прогресса', () => {
    const s = formatShareStats(makeData());
    expect(s.levelNumber).toBe(4);
    expect(s.levelTitle).toBe('Уверенный шаг');
    expect(s.xp).toBe(1280);
    expect(s.xpLabel).toBe(`1${NBSP}280`);
    expect(s.mastered).toBe(128);
    expect(s.masteredLabel).toBe('128 слов');
    expect(s.learning).toBe(12);
    expect(s.learningLabel).toBe('12 слов');
    expect(s.streak).toBe(7);
    expect(s.streakLabel).toBe('7 дней');
    expect(s.accuracy).toBeCloseTo(0.756, 10);
    expect(s.accuracyPercent).toBe(76);
    expect(s.accuracyLabel).toBe('76%');
    expect(s.totalWords).toBe(5040);
    expect(s.progress).toBeCloseTo(128 / 5040, 10);
    expect(s.progressPercent).toBe(3);
    expect(s.progressLabel).toBe(`128 из 5${NBSP}040`);
    expect(s.dateLabel).toBe('2026-12-29');
    expect(s.isStart).toBe(false);
  });

  it('склоняет «слово» для освоенных и изучаемых слов', () => {
    const cases: ReadonlyArray<readonly [number, string]> = [
      [0, '0 слов'],
      [1, '1 слово'],
      [2, '2 слова'],
      [3, '3 слова'],
      [4, '4 слова'],
      [5, '5 слов'],
      [11, '11 слов'],
      [12, '12 слов'],
      [14, '14 слов'],
      [21, '21 слово'],
      [22, '22 слова'],
      [25, '25 слов'],
      [100, '100 слов'],
      [101, '101 слово'],
      [111, '111 слов'],
      [112, '112 слов'],
      [1000, `1${NBSP}000 слов`],
    ];
    for (const [n, label] of cases) {
      const s = formatShareStats(makeData({ mastered: n, learning: n, totalWords: 100000 }));
      expect(s.masteredLabel, `mastered=${n}`).toBe(label);
      expect(s.learningLabel, `learning=${n}`).toBe(label);
    }
  });

  it('склоняет «день» для серии', () => {
    const cases: ReadonlyArray<readonly [number, string]> = [
      [0, '0 дней'],
      [1, '1 день'],
      [2, '2 дня'],
      [4, '4 дня'],
      [5, '5 дней'],
      [11, '11 дней'],
      [12, '12 дней'],
      [14, '14 дней'],
      [21, '21 день'],
      [22, '22 дня'],
      [101, '101 день'],
      [111, '111 дней'],
      [365, '365 дней'],
    ];
    for (const [n, label] of cases) {
      expect(formatShareStats(makeData({ streak: n })).streakLabel, `streak=${n}`).toBe(label);
    }
  });

  it('pluralRu корректно обрабатывает отрицательные, дробные и мусорные числа', () => {
    expect(pluralRu(21, 'слово', 'слова', 'слов')).toBe('слово');
    expect(pluralRu(0, 'день', 'дня', 'дней')).toBe('дней');
    expect(pluralRu(-2, 'день', 'дня', 'дней')).toBe('дня');
    expect(pluralRu(-11, 'день', 'дня', 'дней')).toBe('дней');
    expect(pluralRu(2.9, 'день', 'дня', 'дней')).toBe('дня');
    expect(pluralRu(Number.NaN, 'день', 'дня', 'дней')).toBe('дней');
    expect(pluralRu(Number.POSITIVE_INFINITY, 'день', 'дня', 'дней')).toBe('дней');
  });

  it('groupNumber группирует разряды неразрывным пробелом и чистит мусор', () => {
    expect(groupNumber(0)).toBe('0');
    expect(groupNumber(999)).toBe('999');
    expect(groupNumber(1000)).toBe(`1${NBSP}000`);
    expect(groupNumber(5040)).toBe(`5${NBSP}040`);
    expect(groupNumber(1234567)).toBe(`1${NBSP}234${NBSP}567`);
    expect(groupNumber(12.9)).toBe('12');
    expect(groupNumber(-100)).toBe('0');
    expect(groupNumber(Number.NaN)).toBe('0');
    expect(groupNumber(Number.POSITIVE_INFINITY)).toBe('0');
  });

  it('считает проценты точности, округляет и зажимает диапазон 0..100%', () => {
    const cases: ReadonlyArray<readonly [number, number, string]> = [
      [0, 0, '0%'],
      [0.004, 0, '0%'],
      [0.005, 1, '1%'],
      [0.5, 50, '50%'],
      [0.756, 76, '76%'],
      [0.996, 100, '100%'],
      [1, 100, '100%'],
      [-0.4, 0, '0%'],
      [1.8, 100, '100%'],
      [86, 100, '100%'],
      [Number.NaN, 0, '0%'],
      [Number.POSITIVE_INFINITY, 0, '0%'],
      [Number.NEGATIVE_INFINITY, 0, '0%'],
    ];
    for (const [accuracy, percent, label] of cases) {
      const s = formatShareStats(makeData({ accuracy }));
      expect(s.accuracy, `accuracy=${accuracy}`).toBeGreaterThanOrEqual(0);
      expect(s.accuracy, `accuracy=${accuracy}`).toBeLessThanOrEqual(1);
      expect(s.accuracyPercent, `accuracy=${accuracy}`).toBe(percent);
      expect(s.accuracyLabel, `accuracy=${accuracy}`).toBe(label);
    }
  });

  it('зажимает отрицательные значения и ограничивает прогресс единицей', () => {
    const low = formatShareStats(
      makeData({ mastered: -50, learning: -3, streak: -7, xp: -200, accuracy: -1, totalWords: -10 }),
    );
    expect(low.mastered).toBe(0);
    expect(low.learning).toBe(0);
    expect(low.streak).toBe(0);
    expect(low.xp).toBe(0);
    expect(low.accuracy).toBe(0);
    expect(low.accuracyLabel).toBe('0%');
    expect(low.totalWords).toBe(SHARE_TOTAL_WORDS);
    expect(low.progress).toBe(0);
    expect(low.progressPercent).toBe(0);
    expect(low.progressLabel).toBe(`0 из 5${NBSP}040`);

    const over = formatShareStats(makeData({ mastered: 6000, totalWords: 5040 }));
    expect(over.mastered).toBe(6000);
    expect(over.masteredLabel).toBe(`6${NBSP}000 слов`);
    expect(over.progress).toBe(1);
    expect(over.progressPercent).toBe(100);
    expect(over.progressLabel).toBe(`6${NBSP}000 из 5${NBSP}040`);
  });

  it('отбрасывает дробные хвосты счётчиков и не доверяет NaN/Infinity', () => {
    const s = formatShareStats({
      ...makeData(),
      mastered: 12.9,
      learning: 3.7,
      streak: 2.9,
      xp: 99.9,
      levelNumber: 4.9,
      totalWords: 0,
    });
    expect(s.mastered).toBe(12);
    expect(s.learning).toBe(3);
    expect(s.streak).toBe(2);
    expect(s.xp).toBe(99);
    expect(s.levelNumber).toBe(4);
    expect(s.totalWords).toBe(SHARE_TOTAL_WORDS);
    expect(s.progress).toBeCloseTo(12 / SHARE_TOTAL_WORDS, 10);

    const junk = formatShareStats(
      makeData({
        levelNumber: Number.NaN,
        mastered: Number.POSITIVE_INFINITY,
        learning: Number.NaN,
        streak: Number.NEGATIVE_INFINITY,
        xp: Number.NaN,
        accuracy: Number.NaN,
        totalWords: Number.NaN,
      }),
    );
    expect(junk.levelNumber).toBe(1);
    expect(junk.mastered).toBe(0);
    expect(junk.learning).toBe(0);
    expect(junk.streak).toBe(0);
    expect(junk.xp).toBe(0);
    expect(junk.accuracyPercent).toBe(0);
    expect(junk.totalWords).toBe(SHARE_TOTAL_WORDS);
    expect(junk.progress).toBe(0);
  });

  it('для пустых данных рисует «Начало пути» и нулевые подписи', () => {
    const zero = formatShareStats({
      levelTitle: '   ',
      levelNumber: 0,
      xp: 0,
      mastered: 0,
      learning: 0,
      streak: 0,
      accuracy: 0,
      totalWords: 0,
      dateLabel: '  ',
    });
    expect(zero.isStart).toBe(true);
    expect(zero.levelTitle).toBe('Начало пути');
    expect(zero.levelNumber).toBe(1);
    expect(zero.masteredLabel).toBe('0 слов');
    expect(zero.learningLabel).toBe('0 слов');
    expect(zero.streakLabel).toBe('0 дней');
    expect(zero.accuracyLabel).toBe('0%');
    expect(zero.xpLabel).toBe('0');
    expect(zero.progress).toBe(0);
    expect(zero.progressPercent).toBe(0);
    expect(zero.progressLabel).toBe(`0 из 5${NBSP}040`);
    expect(zero.totalWords).toBe(SHARE_TOTAL_WORDS);
    expect(zero.dateLabel).toBe('');
  });

  it('терпит отсутствующие поля (undefined) как нулевые значения', () => {
    const s = formatShareStats({} as ShareCardData);
    expect(s.levelNumber).toBe(1);
    expect(s.levelTitle).toBe('Начало пути');
    expect(s.isStart).toBe(true);
    expect(s.masteredLabel).toBe('0 слов');
    expect(s.streakLabel).toBe('0 дней');
    expect(s.accuracyLabel).toBe('0%');
    expect(s.xpLabel).toBe('0');
    expect(s.progressLabel).toBe(`0 из 5${NBSP}040`);
    expect(s.dateLabel).toBe('');
  });

  it('не подставляет «Начало пути», если слова уже есть, и чистит заголовок с датой', () => {
    const fallback = formatShareStats(makeData({ levelTitle: '', levelNumber: 3, mastered: 5 }));
    expect(fallback.levelTitle).toBe('Уровень 3');
    expect(fallback.isStart).toBe(false);

    const messy = formatShareStats(
      makeData({ levelTitle: '  Первые\n\tшаги 🔥  ', dateLabel: '  29   декабря\n2026 ✨ ' }),
    );
    expect(messy.levelTitle).toBe('Первые шаги');
    expect(messy.dateLabel).toBe('29 декабря 2026');
  });

  it('учитывает собственный размер словаря', () => {
    const s = formatShareStats(makeData({ mastered: 25, totalWords: 100 }));
    expect(s.totalWords).toBe(100);
    expect(s.progress).toBeCloseTo(0.25, 10);
    expect(s.progressPercent).toBe(25);
    expect(s.progressLabel).toBe('25 из 100');

    const almost = formatShareStats(makeData({ mastered: 5039, totalWords: 5040 }));
    expect(almost.progress).toBeLessThan(1);
    expect(almost.progressPercent).toBe(100);
  });
});

/* ------------------------------------------------------------------ */
/* shareText                                                           */
/* ------------------------------------------------------------------ */

describe('shareText', () => {
  it('собирает две строки с уровнем и статистикой', () => {
    const text = shareText(makeData());
    const lines = text.split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe('Lexi · Уровень 4 «Уверенный шаг»');
    expect(lines[1]).toBe(`Освоено 128 слов из 5${NBSP}040 · серия 7 дней · точность 76%`);
  });

  it('не содержит эмодзи и лишних управляющих символов', () => {
    const samples: ShareCardData[] = [
      makeData(),
      makeData({ mastered: 0, levelTitle: '', streak: 0, accuracy: 0 }),
      makeData({ levelTitle: '🔥 Топ 🔥', mastered: 1, streak: 1, accuracy: 1 }),
    ];
    for (const sample of samples) {
      const text = shareText(sample);
      expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
      expect(text).not.toMatch(/[\u{FE0F}\u{200D}]/u);
      // Разрешён только один \n — разделитель двух строк.
      expect(text).not.toMatch(/[\u0000-\u0009\u000B-\u001F\u007F]/u);
      expect(text.split('\n')).toHaveLength(2);
      expect(text.length).toBeLessThanOrEqual(140);
    }
  });

  it('обрабатывает нулевые значения и пустой заголовок', () => {
    const text = shareText({
      levelTitle: '',
      levelNumber: 0,
      xp: 0,
      mastered: 0,
      learning: 0,
      streak: 0,
      accuracy: 0,
      totalWords: 0,
      dateLabel: '',
    });
    expect(text).toBe(
      `Lexi · Уровень 1 «Начало пути»\nОсвоено 0 слов из 5${NBSP}040 · серия 0 дней · точность 0%`,
    );
  });

  it('не дублирует «Уровень N», если название не передано, а слова уже есть', () => {
    const text = shareText(makeData({ levelTitle: '', levelNumber: 3, mastered: 5, streak: 1, accuracy: 1 }));
    const lines = text.split('\n');
    expect(lines[0]).toBe('Lexi · Уровень 3');
    expect(lines[1]).toBe(`Освоено 5 слов из 5${NBSP}040 · серия 1 день · точность 100%`);
  });

  it('зажимает мусорные значения и склеивает многострочный заголовок', () => {
    const text = shareText(
      makeData({
        levelNumber: -5,
        mastered: -10,
        streak: -1,
        accuracy: 3,
        totalWords: Number.NaN,
        levelTitle: '  Первые\n  шаги ',
      }),
    );
    expect(text).toBe(
      `Lexi · Уровень 1 «Первые шаги»\nОсвоено 0 слов из 5${NBSP}040 · серия 0 дней · точность 100%`,
    );
  });

  it('правильно склоняет одно слово и один день', () => {
    const text = shareText(
      makeData({ mastered: 1, streak: 1, accuracy: 0.5, levelTitle: 'Первый шаг', levelNumber: 1 }),
    );
    expect(text).toBe(
      `Lexi · Уровень 1 «Первый шаг»\nОсвоено 1 слово из 5${NBSP}040 · серия 1 день · точность 50%`,
    );
  });
});

/* ------------------------------------------------------------------ */
/* renderShareCard                                                     */
/* ------------------------------------------------------------------ */

describe('renderShareCard', () => {
  it('возвращает null в среде без document (SSR/нода) и не бросает', async () => {
    vi.stubGlobal('document', undefined);
    await expect(renderShareCard(makeData())).resolves.toBeNull();
    await expect(renderShareCard(makeData({ mastered: 0, levelTitle: '' }))).resolves.toBeNull();
  });

  it('возвращает null, если canvas или 2D-контекст недоступны', async () => {
    vi.stubGlobal('document', { createElement: () => null });
    await expect(renderShareCard(makeData())).resolves.toBeNull();

    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: () => null, toBlob: vi.fn() }),
    });
    await expect(renderShareCard(makeData())).resolves.toBeNull();

    vi.stubGlobal('document', {
      createElement: () => {
        throw new Error('canvas недоступен');
      },
    });
    await expect(renderShareCard(makeData())).resolves.toBeNull();
  });

  it('рисует карточку 1080×1350 и возвращает PNG Blob', async () => {
    const fake = stubCanvas();
    const blob = await renderShareCard(makeData());

    expect(blob).toBeInstanceOf(Blob);
    expect(blob?.type).toBe('image/png');
    expect(SHARE_CARD_WIDTH).toBe(1080);
    expect(SHARE_CARD_HEIGHT).toBe(1350);
    expect(fake.canvas.width).toBe(SHARE_CARD_WIDTH);
    expect(fake.canvas.height).toBe(SHARE_CARD_HEIGHT);
    expect(fake.toBlob).toHaveBeenCalledTimes(1);
    expect(fake.toBlob.mock.calls[0]?.[1]).toBe('image/png');

    expect(fake.calls).toContain('fillRect');
    expect(fake.calls).toContain('fillText');
    expect(fake.calls).toContain('arc');
    expect(fake.calls).toContain('clip');
    expect(fake.calls).toContain('stroke');

    const expectedTexts = [
      'Lexi',
      '.',
      'RU ↔ EN',
      'УРОВЕНЬ 4',
      'Уверенный шаг',
      'ОСВОЕНО СЛОВ',
      '128',
      `из 5${NBSP}040 слов`,
      'СЕРИЯ ДНЕЙ',
      'ТОЧНОСТЬ',
      'ОПЫТ XP',
      '7',
      '76%',
      `1${NBSP}280`,
      'ПРОГРЕСС СЛОВАРЯ',
      `128 из 5${NBSP}040`,
      'В процессе изучения — 12 слов',
      'Слова, которые остаются',
      '2026-12-29',
    ];
    for (const text of expectedTexts) {
      expect(fake.texts, text).toContain(text);
    }
  });

  it('красиво рисует нулевой прогресс: 0 слов и «Начало пути»', async () => {
    const fake = stubCanvas();
    const blob = await renderShareCard({
      levelTitle: '',
      levelNumber: 0,
      xp: 0,
      mastered: 0,
      learning: 0,
      streak: 0,
      accuracy: 0,
      totalWords: 5040,
      dateLabel: '',
    });

    expect(blob).toBeInstanceOf(Blob);
    expect(fake.texts).toContain('Начало пути');
    expect(fake.texts).toContain('УРОВЕНЬ 1');
    expect(fake.texts).toContain('0');
    expect(fake.texts).toContain(`из 5${NBSP}040 слов`);
    expect(fake.texts).toContain(`0 из 5${NBSP}040`);
    expect(fake.texts).toContain('0%');
    expect(fake.texts).toContain('В процессе изучения — 0 слов');
    expect(fake.texts).toContain('Слова, которые остаются');
  });

  it('возвращает null, если toBlob вернул null или бросил исключение', async () => {
    stubCanvas({ toBlob: 'callback-null' });
    await expect(renderShareCard(makeData())).resolves.toBeNull();

    stubCanvas({ toBlob: 'throw' });
    await expect(renderShareCard(makeData())).resolves.toBeNull();
  });

  it('возвращает null по защитному таймауту, если toBlob не вызвал callback', async () => {
    vi.useFakeTimers();
    try {
      stubCanvas({ toBlob: 'silent' });
      const pending = renderShareCard(makeData());
      await vi.advanceTimersByTimeAsync(SHARE_RENDER_TIMEOUT_MS);
      await expect(pending).resolves.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

/* ------------------------------------------------------------------ */
/* shareOrDownloadPng                                                  */
/* ------------------------------------------------------------------ */

describe('shareOrDownloadPng', () => {
  const PNG_BLOB = new Blob(['png'], { type: 'image/png' });

  it('возвращает failed в среде без DOM и Web Share, не бросая', async () => {
    vi.stubGlobal('navigator', {});
    const result: ShareOutcome = await shareOrDownloadPng(PNG_BLOB, 'lexi.png', 'текст');
    expect(result).toBe('failed');
  });

  it('отдаёт PNG через navigator.share, когда файлы поддерживаются', async () => {
    const share = vi.fn(async (_data?: ShareData): Promise<void> => {});
    const canShare = vi.fn((data?: ShareData) => Boolean(data?.files && data.files.length > 0));
    vi.stubGlobal('navigator', { canShare, share });
    const dom = stubDownloadDom();

    const result = await shareOrDownloadPng(PNG_BLOB, 'lexi-progress.png', 'Lexi · текст');

    expect(result).toBe('shared');
    expect(canShare).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledTimes(1);
    const payload = share.mock.calls[0]?.[0];
    expect(payload?.title).toBe('Lexi');
    expect(payload?.text).toBe('Lexi · текст');
    const files = payload?.files ?? [];
    expect(files).toHaveLength(1);
    const file = files[0];
    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe('lexi-progress.png');
    expect(file.type).toBe('image/png');
    expect(dom.link.click).not.toHaveBeenCalled();
    expect(dom.createObjectURL).not.toHaveBeenCalled();
  });

  it('очищает имя файла перед шарингом', async () => {
    const share = vi.fn(async (_data?: ShareData): Promise<void> => {});
    vi.stubGlobal('navigator', { canShare: () => true, share });

    expect(await shareOrDownloadPng(PNG_BLOB, '  ../Мой: прогресс?.png  ', '')).toBe('shared');
    expect(share.mock.calls[0]?.[0]?.files?.[0]?.name).toBe('Мой-прогресс.png');
  });

  it('скачивает файл через <a download>, если Web Share недоступен', async () => {
    vi.stubGlobal('navigator', {});
    const dom = stubDownloadDom();

    const result = await shareOrDownloadPng(PNG_BLOB, 'lexi.png', 'текст');

    expect(result).toBe('downloaded');
    expect(dom.createElement).toHaveBeenCalledWith('a');
    expect(dom.createObjectURL).toHaveBeenCalledTimes(1);
    expect(dom.createObjectURL.mock.calls[0]?.[0]).toBe(PNG_BLOB);
    expect(dom.link.href).toBe('blob:lexi-card');
    expect(dom.link.download).toBe('lexi.png');
    expect(dom.link.rel).toBe('noopener');
    expect(dom.link.style.display).toBe('none');
    expect(dom.appendChild).toHaveBeenCalledWith(dom.link);
    expect(dom.link.click).toHaveBeenCalledTimes(1);
    expect(dom.link.remove).toHaveBeenCalledTimes(1);
    expect(dom.revokeObjectURL).toHaveBeenCalledWith('blob:lexi-card');
  });

  it('подставляет запасное имя и расширение .png при скачивании', async () => {
    vi.stubGlobal('navigator', {});
    const first = stubDownloadDom();
    expect(await shareOrDownloadPng(PNG_BLOB, '   ', '')).toBe('downloaded');
    expect(first.link.download).toBe('lexi-card.png');

    const second = stubDownloadDom();
    expect(await shareOrDownloadPng(PNG_BLOB, 'progress', '')).toBe('downloaded');
    expect(second.link.download).toBe('progress.png');

    const third = stubDownloadDom();
    expect(await shareOrDownloadPng(PNG_BLOB, 'progress.PNG', '')).toBe('downloaded');
    expect(third.link.download).toBe('progress.PNG');
  });

  it('скачивает файл, если canShare вернул false', async () => {
    const share = vi.fn(async (_data?: ShareData): Promise<void> => {});
    vi.stubGlobal('navigator', { canShare: () => false, share });
    const dom = stubDownloadDom();

    expect(await shareOrDownloadPng(PNG_BLOB, 'lexi', '')).toBe('downloaded');
    expect(share).not.toHaveBeenCalled();
    expect(dom.link.click).toHaveBeenCalledTimes(1);
    expect(dom.link.download).toBe('lexi.png');
  });

  it('скачивает файл, если canShare бросил исключение', async () => {
    const share = vi.fn(async (_data?: ShareData): Promise<void> => {});
    vi.stubGlobal('navigator', {
      canShare: () => {
        throw new TypeError('canShare упал');
      },
      share,
    });
    const dom = stubDownloadDom();

    expect(await shareOrDownloadPng(PNG_BLOB, 'lexi.png', '')).toBe('downloaded');
    expect(share).not.toHaveBeenCalled();
    expect(dom.link.click).toHaveBeenCalledTimes(1);
  });

  it('не скачивает файл, если пользователь отменил шаринг (AbortError)', async () => {
    const abort = Object.assign(new Error('Отмена'), { name: 'AbortError' });
    const share = vi.fn(async (_data?: ShareData): Promise<void> => {
      throw abort;
    });
    vi.stubGlobal('navigator', { canShare: () => true, share });
    const dom = stubDownloadDom();

    expect(await shareOrDownloadPng(PNG_BLOB, 'lexi.png', '')).toBe('failed');
    expect(share).toHaveBeenCalledTimes(1);
    expect(dom.createElement).not.toHaveBeenCalled();
    expect(dom.createObjectURL).not.toHaveBeenCalled();
    expect(dom.link.click).not.toHaveBeenCalled();
  });

  it('распознаёт отмену шаринга и в виде DOMException', async () => {
    const share = vi.fn(async (_data?: ShareData): Promise<void> => {
      throw new DOMException('Aborted', 'AbortError');
    });
    vi.stubGlobal('navigator', { canShare: () => true, share });
    const dom = stubDownloadDom();

    expect(await shareOrDownloadPng(PNG_BLOB, 'lexi.png', '')).toBe('failed');
    expect(dom.link.click).not.toHaveBeenCalled();
  });

  it('скачивает файл при другой ошибке шаринга (например, NotAllowedError)', async () => {
    const notAllowed = Object.assign(new Error('Нет разрешения'), { name: 'NotAllowedError' });
    const share = vi.fn(async (_data?: ShareData): Promise<void> => {
      throw notAllowed;
    });
    vi.stubGlobal('navigator', { canShare: () => true, share });
    const dom = stubDownloadDom();

    expect(await shareOrDownloadPng(PNG_BLOB, 'lexi.png', '')).toBe('downloaded');
    expect(share).toHaveBeenCalledTimes(1);
    expect(dom.link.click).toHaveBeenCalledTimes(1);
    expect(dom.revokeObjectURL).toHaveBeenCalledWith('blob:lexi-card');
  });

  it('возвращает failed и освобождает URL, если клик по ссылке упал', async () => {
    vi.stubGlobal('navigator', {});
    const dom = stubDownloadDom({ clickError: new Error('Клик заблокирован') });

    expect(await shareOrDownloadPng(PNG_BLOB, 'lexi.png', '')).toBe('failed');
    expect(dom.link.click).toHaveBeenCalledTimes(1);
    expect(dom.revokeObjectURL).toHaveBeenCalledWith('blob:lexi-card');
  });

  it('возвращает failed, если создать ссылку или blob-URL не удалось', async () => {
    vi.stubGlobal('navigator', {});
    const dom = stubDownloadDom({ createElementFails: true });
    expect(await shareOrDownloadPng(PNG_BLOB, 'lexi.png', '')).toBe('failed');
    expect(dom.revokeObjectURL).toHaveBeenCalledWith('blob:lexi-card');

    stubDownloadDom();
    const revoke = vi.fn((_url: string) => {});
    vi.stubGlobal('URL', {
      createObjectURL: () => {
        throw new Error('blob недоступен');
      },
      revokeObjectURL: revoke,
    });
    expect(await shareOrDownloadPng(PNG_BLOB, 'lexi.png', '')).toBe('failed');
    expect(revoke).not.toHaveBeenCalled();
  });

  it('скачивает файл, если конструктор File недоступен', async () => {
    const share = vi.fn(async (_data?: ShareData): Promise<void> => {});
    vi.stubGlobal('navigator', { canShare: () => true, share });
    const dom = stubDownloadDom();
    vi.stubGlobal('File', undefined);

    expect(await shareOrDownloadPng(PNG_BLOB, 'lexi.png', '')).toBe('downloaded');
    expect(share).not.toHaveBeenCalled();
    expect(dom.link.click).toHaveBeenCalledTimes(1);
  });
});
