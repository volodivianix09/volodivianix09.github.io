import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CardState } from '../types';
import { speak, speechAvailable, stopSpeaking } from './speech';
import {
  STORAGE_KEY,
  createDefaultProgress,
  defaultSettings,
  exportProgress,
  importProgress,
  loadProgress,
  sanitizeProgress,
  saveProgress,
} from './storage';

const NOW = 1_770_000_000_000;

function validCard(over: Partial<CardState> = {}): CardState {
  return {
    wordId: 'alpha',
    reps: 2,
    lapses: 1,
    interval: 3,
    ease: 2.5,
    dueAt: NOW + 3 * 86_400_000,
    lastReviewedAt: NOW,
    phase: 'review',
    ...over,
  };
}

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItem: vi.fn((key: string) => (data.has(key) ? (data.get(key) as string) : null)),
    setItem: vi.fn((key: string, value: string) => {
      data.set(key, String(value));
    }),
  };
}

function sampleProgress() {
  const progress = createDefaultProgress();
  progress.cards.alpha = validCard();
  progress.cards.beta = validCard({
    wordId: 'beta',
    reps: 4,
    interval: 19,
    ease: 2.7,
    phase: 'mastered',
  });
  progress.days['2026-03-10'] = { reviewed: 3, known: 2, learned: 1, xp: 22 };
  progress.bestStreak = 4;
  progress.settings = { ...defaultSettings(), dailyGoal: 30, theme: 'dark', onboardingDone: true };
  return progress;
}

describe('storage: значения по умолчанию', () => {
  it('defaultSettings возвращает эталонные настройки и новый объект при каждом вызове', () => {
    const s = defaultSettings();
    expect(s).toEqual({
      dailyGoal: 20,
      direction: 'en-ru',
      autoSpeak: true,
      haptics: true,
      theme: 'system',
      onboardingDone: false,
      topics: [],
      cardMode: 'visible',
      firstLessonDone: false,
      sessionFormat: 'cards',
      sound: true,
    });
    s.dailyGoal = 99;
    expect(defaultSettings().dailyGoal).toBe(20);
  });

  it('createDefaultProgress возвращает пустой прогресс версии 1', () => {
    expect(createDefaultProgress()).toEqual({
      version: 1,
      cards: {},
      days: {},
      bestStreak: 0,
      settings: defaultSettings(),
      favorites: [],
      achievements: [],
    });
    expect(STORAGE_KEY).toBe('lexi.progress.v1');
  });
});

describe('storage: sanitizeProgress', () => {
  it('невалидные корневые значения заменяет значениями по умолчанию', () => {
    for (const garbage of [null, undefined, 42, 'progress', true, [], [1, 2]]) {
      expect(sanitizeProgress(garbage)).toEqual(createDefaultProgress());
    }
    expect(sanitizeProgress({})).toEqual(createDefaultProgress());
  });

  it('сливает настройки: валидные сохраняет, битые заменяет, false не теряет', () => {
    const s = sanitizeProgress({
      settings: {
        dailyGoal: 1,
        direction: 'sideways',
        autoSpeak: false,
        haptics: 'yes',
        theme: 'neon',
        onboardingDone: true,
      },
    }).settings;
    expect(s).toEqual({
      dailyGoal: 5,
      direction: 'en-ru',
      autoSpeak: false,
      haptics: true,
      theme: 'system',
      onboardingDone: true,
      topics: [],
      cardMode: 'visible',
      firstLessonDone: false,
      sessionFormat: 'cards',
      sound: true,
    });
  });

  it('cardMode: quiz сохраняется, неизвестные значения сбрасываются на visible', () => {
    expect(sanitizeProgress({ settings: { cardMode: 'quiz' } }).settings.cardMode).toBe('quiz');
    expect(sanitizeProgress({ settings: { cardMode: 'visible' } }).settings.cardMode).toBe('visible');
    expect(sanitizeProgress({ settings: { cardMode: 'weird' } }).settings.cardMode).toBe('visible');
    expect(sanitizeProgress({}).settings.cardMode).toBe('visible');
  });

  it('topics: оставляет только известные темы без повторов, пустой или битый список — все темы', () => {
    expect(sanitizeProgress({ settings: { topics: ['food', 'travel', 'food', 'nope', 42] } }).settings.topics).toEqual([
      'food',
      'travel',
    ]);
    expect(sanitizeProgress({ settings: { topics: [] } }).settings.topics).toEqual([]);
    expect(sanitizeProgress({ settings: { topics: 'food' } }).settings.topics).toEqual([]);
    expect(sanitizeProgress({}).settings.topics).toEqual([]);
  });

  it('dailyGoal ограничивает 5..200, направление и тему проверяет по допустимым значениям', () => {
    expect(sanitizeProgress({ settings: { dailyGoal: 999 } }).settings.dailyGoal).toBe(200);
    expect(sanitizeProgress({ settings: { dailyGoal: -10 } }).settings.dailyGoal).toBe(5);
    expect(sanitizeProgress({ settings: { dailyGoal: '30' } }).settings.dailyGoal).toBe(20);
    expect(sanitizeProgress({ settings: { dailyGoal: Number.NaN } }).settings.dailyGoal).toBe(20);
    expect(sanitizeProgress({ settings: { dailyGoal: Number.POSITIVE_INFINITY } }).settings.dailyGoal).toBe(20);
    expect(
      sanitizeProgress({
        settings: { dailyGoal: 35, direction: 'ru-en', theme: 'light', autoSpeak: true, haptics: false },
      }).settings,
    ).toEqual({
      dailyGoal: 35,
      direction: 'ru-en',
      autoSpeak: true,
      haptics: false,
      theme: 'light',
      onboardingDone: false,
      topics: [],
      cardMode: 'visible',
      firstLessonDone: false,
      sessionFormat: 'cards',
      sound: true,
    });
  });

  it('новые поля 2.0: формат, звук, избранное и достижения валидируются', () => {
    expect(sanitizeProgress({ settings: { sessionFormat: 'typing', sound: false } }).settings).toMatchObject({
      sessionFormat: 'typing',
      sound: false,
    });
    expect(sanitizeProgress({ settings: { sessionFormat: 'nope', sound: 'yes' } }).settings).toMatchObject({
      sessionFormat: 'cards',
      sound: true,
    });
    const p = sanitizeProgress({ favorites: ['food-001', 'food-001', 'bad id', 7, 'x'], achievements: ['first-steps', 'first-steps', 5] });
    expect(p.favorites).toEqual(['food-001', 'x']);
    expect(p.achievements).toEqual(['first-steps']);
    expect(sanitizeProgress({ favorites: 'food-001', achievements: null })).toMatchObject({ favorites: [], achievements: [] });
  });

  it('чистит карточки: валидные нормализует, невалидные отбрасывает', () => {
    const rawCards: Record<string, unknown> = {
      alpha: { ...validCard(), wordId: undefined, ease: 9, reps: 2.9, interval: 3.7, lapses: 1.2 },
      beta: {
        ...validCard(),
        wordId: 'beta-custom',
        ease: 0.2,
        lastReviewedAt: null,
        phase: 'learning',
        interval: 0,
        dueAt: 123,
      },
      gamma: { ...validCard(), ease: 'oops' },
      'negative-reps': { ...validCard(), reps: -1 },
      'string-reps': { ...validCard(), reps: '2' },
      'nan-lapses': { ...validCard(), lapses: Number.NaN },
      'negative-lapses': { ...validCard(), lapses: -0.5 },
      'infinite-interval': { ...validCard(), interval: Number.POSITIVE_INFINITY },
      'bad-due': { ...validCard(), dueAt: null },
      'bad-last-reviewed': { ...validCard(), lastReviewedAt: 'yesterday' },
      'missing-last-reviewed': { ...validCard(), lastReviewedAt: undefined },
      'bad-phase': { ...validCard(), phase: 'done' },
      broken: 42,
      nothing: null,
      listed: [],
    };
    const p = sanitizeProgress({ cards: rawCards });

    expect(Object.keys(p.cards).sort()).toEqual(['alpha', 'beta', 'gamma']);
    expect(p.cards.alpha).toEqual(validCard({ wordId: 'alpha', reps: 2, lapses: 1, interval: 3, ease: 2.8 }));
    expect(p.cards.beta).toEqual(
      validCard({
        wordId: 'beta-custom',
        reps: 2,
        lapses: 1,
        interval: 0,
        ease: 1.3,
        dueAt: 123,
        lastReviewedAt: null,
        phase: 'learning',
      }),
    );
    expect(p.cards.gamma).toEqual(validCard({ ease: 2.5 }));
  });

  it('безопасно обрабатывает ключ __proto__ в карточках', () => {
    const raw: unknown = JSON.parse(
      '{"cards":{"__proto__":{"reps":1,"lapses":0,"interval":1,"ease":2.5,"dueAt":5,"lastReviewedAt":5,"phase":"review"}}}',
    );
    const p = sanitizeProgress(raw);
    expect(Object.getPrototypeOf(p.cards)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).wordId).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(p.cards, '__proto__')).toBe(true);
    expect(p.cards['__proto__'].wordId).toBe('__proto__');
  });

  it('чистит дни: оставляет только YYYY-MM-DD с неотрицательными числами, округляя вниз', () => {
    const rawDays: Record<string, unknown> = {
      '2026-03-10': { reviewed: 3.9, known: 5, learned: 1.2, xp: 25.8 },
      '2026-03-09': { reviewed: 2, known: 1, learned: 1, xp: 0 },
      '2026-3-9': { reviewed: 1, known: 1, learned: 0, xp: 10 },
      today: { reviewed: 1, known: 1, learned: 0, xp: 10 },
      '2026-03-08T00:00': { reviewed: 1, known: 1, learned: 0, xp: 10 },
      '2026-03-07': null,
      '2026-03-06': { reviewed: -1, known: 1, learned: 0, xp: 10 },
      '2026-03-05': { reviewed: 1, known: 1, learned: 0, xp: -5 },
      '2026-03-04': { reviewed: '1', known: 1, learned: 0, xp: 10 },
      '2026-03-03': { reviewed: 1, known: 1, learned: 0 },
      '2026-03-02': { reviewed: Number.POSITIVE_INFINITY, known: 1, learned: 0, xp: 10 },
    };
    const p = sanitizeProgress({ days: rawDays });
    expect(Object.keys(p.days).sort()).toEqual(['2026-03-09', '2026-03-10']);
    // known > reviewed не обрезается — только floor неотрицательных чисел.
    expect(p.days['2026-03-10']).toEqual({ reviewed: 3, known: 5, learned: 1, xp: 25 });
    expect(p.days['2026-03-09']).toEqual({ reviewed: 2, known: 1, learned: 1, xp: 0 });
  });

  it('bestStreak нормализует, версию всегда приводит к 1', () => {
    expect(sanitizeProgress({ bestStreak: 4.8, version: 99 }).bestStreak).toBe(4);
    expect(sanitizeProgress({ bestStreak: 4.8, version: 99 }).version).toBe(1);
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY, '12', null, undefined]) {
      expect(sanitizeProgress({ bestStreak: bad }).bestStreak).toBe(0);
    }
    expect(sanitizeProgress({ bestStreak: 1e6 }).bestStreak).toBe(1_000_000);
  });

  it('возвращает новые объекты и не разделяет ссылки с исходником', () => {
    const raw = sampleProgress();
    const p = sanitizeProgress(raw);
    expect(p).toEqual(raw);
    expect(p).not.toBe(raw);
    expect(p.cards).not.toBe(raw.cards);
    expect(p.cards.alpha).not.toBe(raw.cards.alpha);
    expect(p.days).not.toBe(raw.days);
    expect(p.settings).not.toBe(raw.settings);
  });
});

describe('storage: loadProgress и saveProgress', () => {
  it('loadProgress: нет хранилища, нет ключа, пустая строка → значения по умолчанию', () => {
    expect(loadProgress(null)).toEqual(createDefaultProgress());
    expect(loadProgress(memoryStorage())).toEqual(createDefaultProgress());
    expect(loadProgress(memoryStorage({ [STORAGE_KEY]: '' }))).toEqual(createDefaultProgress());
    // Без аргумента в Node (нет localStorage) — тоже безопасные значения по умолчанию.
    expect(loadProgress()).toEqual(createDefaultProgress());
  });

  it('loadProgress: битый JSON и исключения хранилища → значения по умолчанию', () => {
    expect(loadProgress(memoryStorage({ [STORAGE_KEY]: '{oops' }))).toEqual(createDefaultProgress());
    expect(loadProgress(memoryStorage({ [STORAGE_KEY]: 'null' }))).toEqual(createDefaultProgress());
    const throwing = {
      getItem: vi.fn(() => {
        throw new Error('SecurityError');
      }),
    };
    expect(loadProgress(throwing)).toEqual(createDefaultProgress());
  });

  it('loadProgress: читает валидные данные и санитизирует их', () => {
    const progress = sampleProgress();
    const loaded = loadProgress(memoryStorage({ [STORAGE_KEY]: JSON.stringify(progress) }));
    expect(loaded).toEqual(progress);

    const dirty = JSON.stringify({
      cards: { alpha: { ...validCard(), ease: 99 } },
      days: { 'bad-key': { reviewed: 1, known: 1, learned: 0, xp: 1 } },
      settings: { dailyGoal: 5000 },
    });
    const cleaned = loadProgress(memoryStorage({ [STORAGE_KEY]: dirty }));
    expect(cleaned.cards.alpha.ease).toBe(2.8);
    expect(cleaned.days).toEqual({});
    expect(cleaned.settings.dailyGoal).toBe(200);
  });

  it('saveProgress: пишет JSON под STORAGE_KEY и возвращает true', () => {
    const storage = memoryStorage();
    const progress = sampleProgress();
    expect(saveProgress(progress, storage)).toBe(true);
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(storage.setItem).toHaveBeenCalledWith(STORAGE_KEY, JSON.stringify(progress));
    expect(JSON.parse(storage.data.get(STORAGE_KEY) as string)).toEqual(progress);
  });

  it('saveProgress → loadProgress: круговая поездка сохраняет прогресс', () => {
    const storage = memoryStorage();
    const progress = sampleProgress();
    expect(saveProgress(progress, storage)).toBe(true);
    expect(loadProgress(storage)).toEqual(progress);
  });

  it('saveProgress: ошибка хранилища, null или отсутствие localStorage → false без исключений', () => {
    const throwing = {
      setItem: vi.fn(() => {
        throw new Error('QuotaExceededError');
      }),
    };
    expect(saveProgress(createDefaultProgress(), throwing)).toBe(false);
    expect(saveProgress(createDefaultProgress(), null)).toBe(false);
    expect(saveProgress(createDefaultProgress())).toBe(false);
  });
});

describe('storage: exportProgress и importProgress', () => {
  it('exportProgress: красивый JSON-конверт с app, version, exportedAt и progress', () => {
    const progress = sampleProgress();
    const text = exportProgress(progress, NOW);
    expect(text).toContain('\n  "app": "lexi"');
    const parsed = JSON.parse(text);
    expect(parsed).toEqual({
      app: 'lexi',
      version: 1,
      exportedAt: new Date(NOW).toISOString(),
      progress,
    });
    expect(parsed.exportedAt).toBe('2026-02-02T02:40:00.000Z');
    expect(text.split('\n').length).toBeGreaterThan(5);
  });

  it('exportProgress → importProgress: круговая поездка возвращает исходный прогресс', () => {
    const progress = sampleProgress();
    const json = `  ${exportProgress(progress, NOW)}  \n`;
    const result = importProgress(json);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.progress).toEqual(progress);
  });

  it('importProgress принимает «сырой» ProgressData и конверт с пустым progress', () => {
    const progress = sampleProgress();
    const raw = importProgress(JSON.stringify(progress));
    expect(raw.ok).toBe(true);
    if (raw.ok) expect(raw.progress).toEqual(progress);

    const onlyCards = importProgress(JSON.stringify({ cards: { alpha: validCard() } }));
    expect(onlyCards.ok).toBe(true);
    if (onlyCards.ok) {
      expect(Object.keys(onlyCards.progress.cards)).toEqual(['alpha']);
      expect(onlyCards.progress.days).toEqual({});
      expect(onlyCards.progress.settings).toEqual(defaultSettings());
    }

    const onlyDays = importProgress(JSON.stringify({ days: { '2026-03-10': { reviewed: 1, known: 1, learned: 0, xp: 10 } } }));
    expect(onlyDays.ok).toBe(true);
    if (onlyDays.ok) expect(onlyDays.progress.days['2026-03-10']?.xp).toBe(10);

    const wrapperWithGarbage = importProgress(JSON.stringify({ app: 'lexi', progress: { cards: 'nope' } }));
    expect(wrapperWithGarbage.ok).toBe(true);
    if (wrapperWithGarbage.ok) expect(wrapperWithGarbage.progress).toEqual(createDefaultProgress());
  });

  it('importProgress: пустой файл → ошибка на русском', () => {
    for (const empty of ['', '   ', '\n\t ']) {
      const result = importProgress(empty);
      expect(result).toEqual({ ok: false, error: 'Пустой файл.' });
    }
  });

  it('importProgress: битый JSON и не-объекты → ошибка без исключений', () => {
    for (const bad of ['{oops', 'null', '[]', '42', '"строка"', 'true']) {
      const result = importProgress(bad);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.length).toBeGreaterThan(0);
        expect(result.error).toContain('Lexi');
      }
    }
  });

  it('importProgress: объект не похож на прогресс Lexi → ошибка', () => {
    const cases = [
      {},
      { foo: 1 },
      { cards: 'nope', days: 5 },
      { cards: [], days: [] },
      { settings: { dailyGoal: 20 } },
      { app: 'other', progress: { cards: {} } },
      { app: 'lexi', progress: 'nope' },
      { app: 'lexi' },
    ];
    for (const value of cases) {
      const result = importProgress(JSON.stringify(value));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain('не резервная копия Lexi');
    }
  });
});

// ───────────────────────── Озвучка (speech.ts) ─────────────────────────

class FakeUtterance {
  text: string;
  lang = '';
  rate = 1;
  voice: unknown = null;
  constructor(text: string) {
    this.text = text;
  }
}

interface FakeVoice {
  name: string;
  lang: string;
}

function installSpeech(
  voices: FakeVoice[] = [],
  options: { throwOnSpeak?: boolean; throwOnGetVoices?: boolean; throwOnCancel?: boolean } = {},
) {
  const spoken: FakeUtterance[] = [];
  const synth = {
    cancel: vi.fn(() => {
      if (options.throwOnCancel) throw new Error('cancel failed');
    }),
    getVoices: vi.fn(() => {
      if (options.throwOnGetVoices) throw new Error('voices unavailable');
      return voices;
    }),
    speak: vi.fn((utterance: FakeUtterance) => {
      if (options.throwOnSpeak) throw new Error('speak failed');
      spoken.push(utterance);
    }),
  };
  vi.stubGlobal('window', { speechSynthesis: synth });
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
  return { synth, spoken };
}

describe('speech: без window (Node/SSR)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('speechAvailable() === false, speak возвращает false, stopSpeaking не бросает', () => {
    expect(typeof window).toBe('undefined');
    expect(speechAvailable()).toBe(false);
    expect(speak('hello')).toBe(false);
    expect(speak('')).toBe(false);
    expect(() => stopSpeaking()).not.toThrow();
  });
});

describe('speech: со стабом Web Speech API', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('speechAvailable() === true при наличии speechSynthesis и SpeechSynthesisUtterance', () => {
    installSpeech();
    expect(speechAvailable()).toBe(true);
  });

  it('speak: отменяет прошлую озвучку, задаёт en-US и rate 0.92, вызывает speak', () => {
    const { synth, spoken } = installSpeech();
    expect(speak('serendipity')).toBe(true);
    expect(synth.cancel).toHaveBeenCalledTimes(1);
    expect(synth.speak).toHaveBeenCalledTimes(1);
    expect(synth.cancel.mock.invocationCallOrder[0]).toBeLessThan(
      synth.speak.mock.invocationCallOrder[0],
    );
    expect(spoken).toHaveLength(1);
    expect(spoken[0].text).toBe('serendipity');
    expect(spoken[0].lang).toBe('en-US');
    expect(spoken[0].rate).toBe(0.92);
    expect(spoken[0].voice).toBeNull();
  });

  it('speak: пустой или пробельный текст → false, synth.speak не вызывается', () => {
    const { synth } = installSpeech();
    expect(speak('')).toBe(false);
    expect(speak('   \n\t ')).toBe(false);
    expect(synth.speak).not.toHaveBeenCalled();
  });

  it('speak: opts.rate переопределяет скорость', () => {
    const { spoken } = installSpeech();
    expect(speak('slowly', { rate: 0.6 })).toBe(true);
    expect(speak('quickly', { rate: 1.25 })).toBe(true);
    expect(spoken.map((u) => u.rate)).toEqual([0.6, 1.25]);
  });

  it('speak: предпочитает известные английские голоса в порядке подсказок', () => {
    const first = installSpeech([
      { name: 'Milena', lang: 'ru-RU' },
      { name: 'Daniel', lang: 'en-GB' },
      { name: 'Samantha', lang: 'en-US' },
      { name: 'Google US English', lang: 'en-US' },
    ]);
    expect(speak('hello')).toBe(true);
    expect((first.spoken[0].voice as FakeVoice).name).toBe('Google US English');

    const second = installSpeech([
      { name: 'Milena', lang: 'ru-RU' },
      { name: 'Microsoft Aria Online (Natural)', lang: 'en-US' },
      { name: 'Samantha', lang: 'en-US' },
    ]);
    expect(speak('hello')).toBe(true);
    expect((second.spoken[0].voice as FakeVoice).name).toBe('Samantha');

    const third = installSpeech([
      { name: 'Milena', lang: 'ru-RU' },
      { name: 'Some English Voice', lang: 'en-US' },
      { name: 'Microsoft Jenny Online', lang: 'en-US' },
    ]);
    expect(speak('hello')).toBe(true);
    expect((third.spoken[0].voice as FakeVoice).name).toBe('Microsoft Jenny Online');

    const fourth = installSpeech([
      { name: 'Milena', lang: 'ru-RU' },
      { name: 'Microsoft Guy Online', lang: 'en-US' },
      { name: 'Microsoft Aria Online', lang: 'en-US' },
    ]);
    expect(speak('hello')).toBe(true);
    expect((fourth.spoken[0].voice as FakeVoice).name).toBe('Microsoft Aria Online');
  });

  it('speak: без известных имён выбирает en-US, затем en-GB, затем любой en-*', () => {
    const us = installSpeech([
      { name: 'Milena', lang: 'ru-RU' },
      { name: 'Hans', lang: 'de-DE' },
      { name: 'Kate', lang: 'en-GB' },
      { name: 'Alex', lang: 'en-US' },
    ]);
    expect(speak('hello')).toBe(true);
    expect((us.spoken[0].voice as FakeVoice).name).toBe('Alex');

    const gb = installSpeech([
      { name: 'Milena', lang: 'ru-RU' },
      { name: 'Matilda', lang: 'en-AU' },
      { name: 'Kate', lang: 'en-GB' },
    ]);
    expect(speak('hello')).toBe(true);
    expect((gb.spoken[0].voice as FakeVoice).name).toBe('Kate');

    const anyEnglish = installSpeech([
      { name: 'Milena', lang: 'ru-RU' },
      { name: 'Hans', lang: 'de-DE' },
      { name: 'Matilda', lang: 'en-AU' },
    ]);
    expect(speak('hello')).toBe(true);
    expect((anyEnglish.spoken[0].voice as FakeVoice).name).toBe('Matilda');

    const noEnglish = installSpeech([
      { name: 'Milena', lang: 'ru-RU' },
      { name: 'Hans', lang: 'de-DE' },
    ]);
    expect(speak('hello')).toBe(true);
    expect(noEnglish.spoken[0].voice).toBeNull();
  });

  it('speak: ошибки синтеза перехватываются и дают false', () => {
    const failingSpeak = installSpeech([], { throwOnSpeak: true });
    expect(speak('hello')).toBe(false);
    expect(failingSpeak.synth.speak).toHaveBeenCalledTimes(1);

    installSpeech([], { throwOnCancel: true });
    expect(speak('hello')).toBe(false);
  });

  it('speak: сбой getVoices не мешает озвучить текст без голоса', () => {
    const { spoken } = installSpeech([], { throwOnGetVoices: true });
    expect(speak('hello')).toBe(true);
    expect(spoken).toHaveLength(1);
    expect(spoken[0].voice).toBeNull();
    expect(spoken[0].lang).toBe('en-US');
  });

  it('stopSpeaking вызывает speechSynthesis.cancel, если синтез доступен', () => {
    const { synth } = installSpeech();
    expect(() => stopSpeaking()).not.toThrow();
    expect(synth.cancel).toHaveBeenCalledTimes(1);
  });

  it('stopSpeaking перехватывает исключение cancel', () => {
    installSpeech([], { throwOnCancel: true });
    expect(() => stopSpeaking()).not.toThrow();
  });
});
