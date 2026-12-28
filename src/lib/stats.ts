/**
 * Статистика и учёт прогресса: дни, серии, точность, XP, активность, темы.
 * Все функции чистые: входные данные не мутируются.
 */
import { TOPICS } from '../data/topics';
import type {
  CardState,
  DayPoint,
  DayStat,
  ProgressData,
  ReviewOutcome,
  SwipeDir,
  TopicId,
  TopicProgress,
  Word,
} from '../types';
import { schedule } from './srs';

/** Сводные показатели прогресса (экспортируются из stats.ts). */
export interface OverallStats {
  totalWords: number;
  reviewed: number;
  mastered: number;
  learning: number;
  fresh: number;
  accuracy: number;
  streak: number;
  bestStreak: number;
  xp: number;
  todayReviewed: number;
  dailyGoal: number;
  goalReached: boolean;
}

const STREAK_CAP_DAYS = 3650;
const WEEKDAY_SHORT_RU = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'] as const;

/** Локальная дата timestamp в формате YYYY-MM-DD. */
export function dayKey(ts: number): string {
  const date = new Date(ts);
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Текущая серия дней с повторениями, заканчивающаяся сегодня.
 * Если сегодня повторений ещё не было, серия, закончившаяся вчера, сохраняется.
 */
export function currentStreak(days: Record<string, DayStat>, now: number): number {
  const base = new Date(now);
  const year = base.getFullYear();
  const month = base.getMonth();
  const day = base.getDate();

  const reviewedOn = (offset: number): boolean => {
    const key = dayKey(new Date(year, month, day - offset).getTime());
    const stat = Object.prototype.hasOwnProperty.call(days, key) ? days[key] : undefined;
    return stat !== undefined && stat.reviewed > 0;
  };

  let offset = 0;
  if (!reviewedOn(0)) {
    if (!reviewedOn(1)) return 0;
    offset = 1;
  }

  let streak = 0;
  while (offset < STREAK_CAP_DAYS && reviewedOn(offset)) {
    streak++;
    offset++;
  }
  return streak;
}

/**
 * Записывает результат свайпа: обновляет карточку, статистику дня, XP и рекорд серии.
 * Возвращает новый ProgressData; исходный объект не изменяется.
 */
export function recordReview(
  progress: ProgressData,
  wordId: string,
  dir: SwipeDir,
  now: number,
): { progress: ProgressData; outcome: ReviewOutcome } {
  const outcome = schedule(progress.cards[wordId], wordId, dir, now);

  const cards: Record<string, CardState> = { ...progress.cards, [wordId]: outcome.state };

  const key = dayKey(now);
  const prev: DayStat | undefined = progress.days[key];
  const nextDay: DayStat = {
    reviewed: (prev?.reviewed ?? 0) + 1,
    known: (prev?.known ?? 0) + (dir === 'know' ? 1 : 0),
    learned: (prev?.learned ?? 0) + (dir === 'know' ? 0 : 1),
    xp: (prev?.xp ?? 0) + outcome.xp,
  };
  const days: Record<string, DayStat> = { ...progress.days, [key]: nextDay };

  const bestStreak = Math.max(progress.bestStreak, currentStreak(days, now));

  // Настройки по значению не меняются, но копируются, чтобы результат не разделял
  // изменяемые объекты с исходным прогрессом.
  const settings: ProgressData['settings'] = { ...progress.settings };
  const nextProgress: ProgressData = { ...progress, cards, days, bestStreak, settings };
  return { progress: nextProgress, outcome };
}

/** Сводная статистика для экрана «Прогресс» и главного экрана. */
export function overallStats(
  progress: ProgressData,
  now: number,
  totalWords: number,
): OverallStats {
  let reviewed = 0;
  let mastered = 0;
  let learning = 0;

  for (const state of Object.values(progress.cards)) {
    if (!state) continue;
    const isReviewed = state.lastReviewedAt !== null;
    if (isReviewed) {
      reviewed++;
      if (state.phase !== 'mastered') learning++;
    }
    if (state.phase === 'mastered') mastered++;
  }

  let knownTotal = 0;
  let reviewedTotal = 0;
  let xp = 0;
  for (const stat of Object.values(progress.days)) {
    if (!stat) continue;
    reviewedTotal += stat.reviewed;
    knownTotal += stat.known;
    xp += stat.xp;
  }

  const accuracy = reviewedTotal > 0 ? knownTotal / reviewedTotal : 0;
  const streak = currentStreak(progress.days, now);
  const bestStreak = Math.max(progress.bestStreak, streak);
  const todayReviewed = progress.days[dayKey(now)]?.reviewed ?? 0;
  const dailyGoal = progress.settings.dailyGoal;
  const fresh = Math.max(0, totalWords - reviewed);

  return {
    totalWords,
    reviewed,
    mastered,
    learning,
    fresh,
    accuracy,
    streak,
    bestStreak,
    xp,
    todayReviewed,
    dailyGoal,
    goalReached: todayReviewed >= dailyGoal,
  };
}

/** Активность за n дней: от самого старого к сегодняшнему (последний элемент — сегодня). */
export function activity(days: Record<string, DayStat>, now: number, n = 14): DayPoint[] {
  const count = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 14;
  const base = new Date(now);
  const year = base.getFullYear();
  const month = base.getMonth();
  const day = base.getDate();

  const points: DayPoint[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const date = new Date(year, month, day - i);
    const key = dayKey(date.getTime());
    const stat = days[key];
    points.push({
      key,
      label: WEEKDAY_SHORT_RU[date.getDay()] ?? '',
      reviewed: stat?.reviewed ?? 0,
      known: stat?.known ?? 0,
      isToday: i === 0,
    });
  }
  return points;
}

/** Прогресс по всем 12 темам словаря (отсутствующие темы присутствуют с нулями). */
export function topicBreakdown(
  words: readonly Word[],
  cards: Record<string, CardState>,
): Record<TopicId, TopicProgress> {
  const result = {} as Record<TopicId, TopicProgress>;
  for (const topic of TOPICS) {
    result[topic.id] = { total: 0, mastered: 0, learning: 0, fresh: 0 };
  }

  for (const word of words) {
    const bucket = result[word.topic];
    if (!bucket) continue;
    bucket.total++;
    const state = cards[word.id];
    if (state && state.phase === 'mastered') {
      bucket.mastered++;
    } else if (state && state.lastReviewedAt !== null) {
      bucket.learning++;
    } else {
      bucket.fresh++;
    }
  }
  return result;
}
