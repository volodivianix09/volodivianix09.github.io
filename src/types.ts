/** Общие типы данных Lexi. Менять только синхронно с lib/* и data/*. */

export type Pos =
  | 'noun'
  | 'verb'
  | 'adjective'
  | 'adverb'
  | 'phrase'
  | 'pronoun'
  | 'preposition'
  | 'conjunction'
  | 'numeral'
  | 'interjection';

export type Level = 'A1' | 'A2' | 'B1' | 'B2' | 'C1';

export type TopicId =
  | 'basics'
  | 'people'
  | 'emotions'
  | 'food'
  | 'travel'
  | 'city'
  | 'home'
  | 'work'
  | 'nature'
  | 'body'
  | 'time'
  | 'tech';

export interface Word {
  /** Стабильный slug, уникальный: латиница в нижнем регистре, дефисы. */
  id: string;
  /** Английское слово или короткая фраза. */
  en: string;
  /** Основной русский перевод — кратко, 1–3 слова. */
  ru: string;
  /** Допустимые синонимы перевода (необязательно). */
  altRu?: string[];
  pos: Pos;
  level: Level;
  topic: TopicId;
  /** Транскрипция IPA без косых черт, например "ɪˈpɪfəni". */
  ipa: string;
  /** Короткий естественный пример на английском (есть не у всех слов). */
  exampleEn?: string;
  /** Перевод примера на русский (вместе с exampleEn). */
  exampleRu?: string;
  /** Подсказка-ассоциация или заметка об употреблении (необязательно). */
  hint?: string;
  /** Словоформы для поиска: went, gone, goes, going (необязательно). */
  forms?: string[];
}

export interface Topic {
  id: TopicId;
  ru: string;
  en: string;
  /** Тон акцента в OKLCH (0–360). */
  hue: number;
}

export type Direction = 'en-ru' | 'ru-en';
export type SwipeDir = 'know' | 'learn';
/** Режим карточки: visible — слово и перевод видны сразу; quiz — сначала только слово, перевод по нажатию. */
export type CardMode = 'visible' | 'quiz';
export type ThemeMode = 'system' | 'light' | 'dark';
export type SessionMode = 'smart' | 'new' | 'review';
/** Формат упражнений в подходе. */
export type SessionFormat = 'cards' | 'choice' | 'typing' | 'listening' | 'mixed';

export interface CardState {
  wordId: string;
  /** Число успешных повторений подряд. */
  reps: number;
  /** Число забываний. */
  lapses: number;
  /** Текущий интервал в днях (0 — в обучении). */
  interval: number;
  /** Множитель лёгкости 1.3–2.8. */
  ease: number;
  /** Момент следующего показа, epoch ms. */
  dueAt: number;
  lastReviewedAt: number | null;
  phase: 'learning' | 'review' | 'mastered';
}

export interface ReviewOutcome {
  state: CardState;
  /** Сколько XP начислено за свайп. */
  xp: number;
  /** Карточка впервые стала освоенной. */
  becameMastered: boolean;
  /** Человекочитаемый интервал: «1 д», «3 д», «скоро». */
  intervalLabel: string;
}

export interface DayStat {
  reviewed: number;
  known: number;
  learned: number;
  xp: number;
}

export interface Settings {
  dailyGoal: number;
  direction: Direction;
  autoSpeak: boolean;
  haptics: boolean;
  theme: ThemeMode;
  onboardingDone: boolean;
  /** Выбранные темы; пустой массив — «все темы». */
  topics: TopicId[];
  /** Как показывать карточку: сразу с переводом или сначала без перевода. */
  cardMode: CardMode;
  /** Первый урок завершён (или из него вышли после свайпов) — подсказки на карточке больше не показываем. */
  firstLessonDone: boolean;
  /** Формат упражнений по умолчанию. */
  sessionFormat: SessionFormat;
  /** Тихие звуковые сигналы правильного/неверного ответа. */
  sound: boolean;
}

export interface ProgressData {
  version: 1;
  cards: Record<string, CardState>;
  /** Ключ — локальная дата YYYY-MM-DD. */
  days: Record<string, DayStat>;
  bestStreak: number;
  settings: Settings;
  /** Избранные слова (id). */
  favorites: string[];
  /** Открытые достижения (id). */
  achievements: string[];
}

export interface SessionConfig {
  topic: TopicId | 'all';
  level: Level | 'all';
  size: number;
  mode: SessionMode;
  /** Формат упражнений; если не задан — карточки. */
  format?: SessionFormat;
}

export interface SessionItem {
  wordId: string;
  dir: SwipeDir;
  at: number;
  intervalLabel: string;
  becameMastered: boolean;
  xp: number;
}

export interface SessionResult {
  items: SessionItem[];
  startedAt: number;
  finishedAt: number;
  xp: number;
}

export interface DayPoint {
  key: string;
  /** Короткая подпись: «пн», «вт»… */
  label: string;
  reviewed: number;
  known: number;
  isToday: boolean;
}

export interface TopicProgress {
  total: number;
  mastered: number;
  learning: number;
  fresh: number;
}
