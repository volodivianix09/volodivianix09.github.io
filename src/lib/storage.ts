/**
 * Хранилище прогресса: localStorage, валидация «грязных» данных,
 * экспорт и импорт резервной копии JSON.
 */
import type { CardState, DayStat, ProgressData, SessionFormat, Settings, TopicId } from '../types';

export const STORAGE_KEY = 'lexi.progress.v1';

const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAILY_GOAL_MIN = 5;
const DAILY_GOAL_MAX = 200;
const DAILY_GOAL_DEFAULT = 20;
const EASE_MIN = 1.3;
const EASE_MAX = 2.8;
const EASE_DEFAULT = 2.5;

const NOT_A_BACKUP = 'Не удалось прочитать файл: это не резервная копия Lexi.';
const EMPTY_FILE = 'Пустой файл.';

type ImportResult = { ok: true; progress: ProgressData } | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Присваивает собственное свойство, не задевая прототип (безопасно для ключа "__proto__"). */
function setOwn<T>(record: Record<string, T>, key: string, value: T): void {
  Object.defineProperty(record, key, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  });
}

export function defaultSettings(): Settings {
  return {
    dailyGoal: DAILY_GOAL_DEFAULT,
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
  };
}

const VALID_FORMATS = new Set<SessionFormat>(['cards', 'choice', 'typing', 'listening', 'mixed']);

const VALID_TOPIC_IDS = new Set<TopicId>([
  'basics',
  'people',
  'emotions',
  'food',
  'travel',
  'city',
  'home',
  'work',
  'nature',
  'body',
  'time',
  'tech',
]);

/** Оставляет только известные темы без повторов; пустой список = все темы. */
function sanitizeTopics(raw: unknown): TopicId[] {
  if (!Array.isArray(raw)) return [];
  const out: TopicId[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && VALID_TOPIC_IDS.has(item as TopicId) && !out.includes(item as TopicId)) {
      out.push(item as TopicId);
    }
  }
  return out;
}

export function createDefaultProgress(): ProgressData {
  return {
    version: 1,
    cards: {},
    days: {},
    bestStreak: 0,
    settings: defaultSettings(),
    favorites: [],
    achievements: [],
  };
}

function sanitizeIdList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && /^[a-z0-9-]{1,64}$/i.test(item) && !out.includes(item)) out.push(item);
  }
  return out;
}

function sanitizeDailyGoal(value: unknown): number {
  if (!isFiniteNumber(value)) return DAILY_GOAL_DEFAULT;
  return clamp(Math.round(value), DAILY_GOAL_MIN, DAILY_GOAL_MAX);
}

function sanitizeSettings(raw: unknown): Settings {
  const defaults = defaultSettings();
  const source = isRecord(raw) ? raw : {};

  const direction = source.direction === 'ru-en' ? 'ru-en' : 'en-ru';
  const theme = source.theme === 'light' || source.theme === 'dark' ? source.theme : 'system';

  return {
    dailyGoal: sanitizeDailyGoal(source.dailyGoal),
    direction,
    autoSpeak: typeof source.autoSpeak === 'boolean' ? source.autoSpeak : defaults.autoSpeak,
    haptics: typeof source.haptics === 'boolean' ? source.haptics : defaults.haptics,
    theme,
    onboardingDone:
      typeof source.onboardingDone === 'boolean' ? source.onboardingDone : defaults.onboardingDone,
    topics: sanitizeTopics(source.topics),
    cardMode: source.cardMode === 'quiz' ? 'quiz' : 'visible',
    firstLessonDone: typeof source.firstLessonDone === 'boolean' ? source.firstLessonDone : false,
    sessionFormat:
      typeof source.sessionFormat === 'string' && VALID_FORMATS.has(source.sessionFormat as SessionFormat)
        ? (source.sessionFormat as SessionFormat)
        : 'cards',
    sound: typeof source.sound === 'boolean' ? source.sound : defaults.sound,
  };
}

function sanitizeCard(key: string, raw: unknown): CardState | null {
  if (!isRecord(raw)) return null;

  const { reps, lapses, interval, ease, dueAt, lastReviewedAt, phase } = raw;

  if (!isFiniteNumber(reps) || reps < 0) return null;
  if (!isFiniteNumber(lapses) || lapses < 0) return null;
  if (!isFiniteNumber(interval) || interval < 0) return null;
  if (!isFiniteNumber(dueAt)) return null;
  if (lastReviewedAt !== null && !isFiniteNumber(lastReviewedAt)) return null;
  if (phase !== 'learning' && phase !== 'review' && phase !== 'mastered') return null;

  const wordId =
    typeof raw.wordId === 'string' && raw.wordId.length > 0 ? raw.wordId : key;

  return {
    wordId,
    reps: Math.floor(reps),
    lapses: Math.floor(lapses),
    interval: Math.floor(interval),
    ease: isFiniteNumber(ease) ? clamp(ease, EASE_MIN, EASE_MAX) : EASE_DEFAULT,
    dueAt,
    lastReviewedAt,
    phase,
  };
}

function sanitizeDay(raw: unknown): DayStat | null {
  if (!isRecord(raw)) return null;

  const { reviewed, known, learned, xp } = raw;
  if (!isFiniteNumber(reviewed) || reviewed < 0) return null;
  if (!isFiniteNumber(known) || known < 0) return null;
  if (!isFiniteNumber(learned) || learned < 0) return null;
  if (!isFiniteNumber(xp) || xp < 0) return null;

  return {
    reviewed: Math.floor(reviewed),
    known: Math.floor(known),
    learned: Math.floor(learned),
    xp: Math.floor(xp),
  };
}

/**
 * Защитная нормализация произвольных данных в валидный ProgressData.
 * Невалидные карточки и дни отбрасываются, настройки дополняются значениями по умолчанию.
 */
export function sanitizeProgress(raw: unknown): ProgressData {
  const result = createDefaultProgress();
  if (!isRecord(raw)) return result;

  result.settings = sanitizeSettings(raw.settings);

  if (isFiniteNumber(raw.bestStreak) && raw.bestStreak >= 0) {
    result.bestStreak = Math.floor(raw.bestStreak);
  }

  if (isRecord(raw.cards)) {
    for (const key of Object.keys(raw.cards)) {
      const card = sanitizeCard(key, raw.cards[key]);
      if (card) setOwn(result.cards, key, card);
    }
  }

  if (isRecord(raw.days)) {
    for (const key of Object.keys(raw.days)) {
      if (!DAY_KEY_RE.test(key)) continue;
      const day = sanitizeDay(raw.days[key]);
      if (day) setOwn(result.days, key, day);
    }
  }

  result.favorites = sanitizeIdList(raw.favorites);
  result.achievements = sanitizeIdList(raw.achievements);

  result.version = 1;
  return result;
}

function defaultStorage(): Storage | null {
  try {
    const ls = (globalThis as typeof globalThis & { localStorage?: Storage }).localStorage;
    return ls ?? null;
  } catch {
    return null;
  }
}

/**
 * Загружает прогресс из хранилища. Любая ошибка (нет ключа, битый JSON,
 * запрещённый localStorage) приводит к значениям по умолчанию.
 */
export function loadProgress(storage?: Pick<Storage, 'getItem'> | null): ProgressData {
  try {
    const store = storage === undefined ? defaultStorage() : storage;
    if (!store) return createDefaultProgress();
    const text = store.getItem(STORAGE_KEY);
    if (typeof text !== 'string' || text.trim() === '') return createDefaultProgress();
    return sanitizeProgress(JSON.parse(text));
  } catch {
    return createDefaultProgress();
  }
}

/** Сохраняет прогресс. Возвращает true при успехе; никогда не бросает исключений. */
export function saveProgress(
  progress: ProgressData,
  storage?: Pick<Storage, 'setItem'> | null,
): boolean {
  try {
    const store = storage === undefined ? defaultStorage() : storage;
    if (!store) return false;
    store.setItem(STORAGE_KEY, JSON.stringify(progress));
    return true;
  } catch {
    return false;
  }
}

/** Сериализует прогресс в красивый JSON-конверт резервной копии. */
export function exportProgress(progress: ProgressData, now: number = Date.now()): string {
  return JSON.stringify(
    {
      app: 'lexi',
      version: 1,
      exportedAt: new Date(now).toISOString(),
      progress,
    },
    null,
    2,
  );
}

/**
 * Разбирает резервную копию Lexi (конверт экспорта или «сырой» ProgressData).
 * Никогда не бросает исключений; при ошибке возвращает ok: false и причину на русском.
 */
export function importProgress(json: string): ImportResult {
  if (typeof json !== 'string' || json.trim() === '') {
    return { ok: false, error: EMPTY_FILE };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, error: NOT_A_BACKUP };
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: NOT_A_BACKUP };
  }

  // Конверт экспорта: { app: 'lexi', version, exportedAt, progress }.
  if (parsed.app === 'lexi' && isRecord(parsed.progress)) {
    return { ok: true, progress: sanitizeProgress(parsed.progress) };
  }

  // «Сырой» объект прогресса: должен содержать хотя бы cards или days как объект.
  if (isRecord(parsed.cards) || isRecord(parsed.days)) {
    return { ok: true, progress: sanitizeProgress(parsed) };
  }

  return { ok: false, error: NOT_A_BACKUP };
}
