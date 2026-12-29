/**
 * Достижения Lexi: каталог, расчёт прогресса и синхронизация открытых наград.
 * Все функции чистые: входные данные не мутируются.
 */
import type { ProgressData } from '../types';
import type { OverallStats } from './stats';

export type AchievementIcon =
  | 'spark'
  | 'flame'
  | 'book'
  | 'target'
  | 'bolt'
  | 'crown'
  | 'star'
  | 'calendar'
  | 'heart'
  | 'trophy';

export interface Achievement {
  id: string;
  title: string;
  description: string;
  icon: AchievementIcon;
  /**
   * Как считается прогресс: mastered — освоенных слов; streak — текущая серия;
   * bestStreak — рекорд серии; xp — всего XP; reviews — всего повторений;
   * days — дней с занятиями; favorites — избранных слов;
   * accuracy — точность (0..1) при минимуме повторений minReviews.
   */
  metric: 'mastered' | 'streak' | 'bestStreak' | 'xp' | 'reviews' | 'days' | 'favorites' | 'accuracy';
  target: number;
  /** Минимум повторений для accuracy-достижений (иначе не считается). */
  minReviews?: number;
}

/**
 * Каталог достижений. Порядок задаёт порядок показа и порядок новых открытий.
 * «Месяц дисциплины» считается по рекорду серии (bestStreak), чтобы прогресс
 * не обнулялся после одного пропущенного дня.
 */
export const ACHIEVEMENTS: readonly Achievement[] = [
  {
    id: 'first-steps',
    title: 'Первые шаги',
    description: 'Освоить первое слово',
    icon: 'spark',
    metric: 'mastered',
    target: 1,
  },
  {
    id: 'warmup',
    title: 'Разогрев',
    description: 'Освоить 10 слов',
    icon: 'book',
    metric: 'mastered',
    target: 10,
  },
  {
    id: 'hundred',
    title: 'Сотня',
    description: 'Освоить 100 слов',
    icon: 'star',
    metric: 'mastered',
    target: 100,
  },
  {
    id: 'half-thousand',
    title: 'Полтысячи',
    description: 'Освоить 500 слов',
    icon: 'trophy',
    metric: 'mastered',
    target: 500,
  },
  {
    id: 'streak-3',
    title: 'Серия 3',
    description: 'Заниматься 3 дня подряд',
    icon: 'flame',
    metric: 'streak',
    target: 3,
  },
  {
    id: 'week-streak',
    title: 'Неделя подряд',
    description: 'Заниматься 7 дней подряд',
    icon: 'calendar',
    metric: 'streak',
    target: 7,
  },
  {
    id: 'month-discipline',
    title: 'Месяц дисциплины',
    description: 'Выдержать серию в 30 дней',
    icon: 'flame',
    metric: 'bestStreak',
    target: 30,
  },
  {
    id: 'xp-1000',
    title: 'Тысяча XP',
    description: 'Набрать 1000 XP',
    icon: 'bolt',
    metric: 'xp',
    target: 1000,
  },
  {
    id: 'xp-5000',
    title: 'Пять тысяч XP',
    description: 'Набрать 5000 XP',
    icon: 'bolt',
    metric: 'xp',
    target: 5000,
  },
  {
    id: 'marathon',
    title: 'Марафонец',
    description: 'Сделать 1000 повторений',
    icon: 'target',
    metric: 'reviews',
    target: 1000,
  },
  {
    id: 'sniper',
    title: 'Снайпер',
    description: 'Держать точность от 90% после 100 повторений',
    icon: 'target',
    metric: 'accuracy',
    target: 0.9,
    minReviews: 100,
  },
  {
    id: 'collector',
    title: 'Коллекционер',
    description: 'Добавить 20 слов в избранное',
    icon: 'heart',
    metric: 'favorites',
    target: 20,
  },
  {
    id: 'consistency',
    title: 'Постоянство',
    description: 'Позаниматься в 30 разных дней',
    icon: 'calendar',
    metric: 'days',
    target: 30,
  },
  {
    id: 'top',
    title: 'Вершина',
    description: 'Освоить все 5040 слов словаря',
    icon: 'crown',
    metric: 'mastered',
    target: 5040,
  },
];

export interface AchievementStatus extends Achievement {
  unlocked: boolean;
  value: number;
  ratio: number;
}

/** Сводка по дням, которая нужна нескольким метрикам сразу. */
interface DaysSummary {
  /** Суммарное число повторений по всем дням. */
  reviews: number;
  /** Число дней, в которых были повторения. */
  activeDays: number;
}

function summarizeDays(days: ProgressData['days']): DaysSummary {
  let reviews = 0;
  let activeDays = 0;
  for (const stat of Object.values(days)) {
    if (!stat) continue;
    const reviewed = Number.isFinite(stat.reviewed) && stat.reviewed > 0 ? stat.reviewed : 0;
    if (reviewed > 0) activeDays++;
    reviews += reviewed;
  }
  return { reviews, activeDays };
}

/** Неотрицательное конечное число; всё остальное (минус, NaN, Infinity) — ноль. */
function safeCount(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Сырое значение метрики до клампинга (может превышать target). */
function metricValue(
  achievement: Achievement,
  progress: ProgressData,
  stats: OverallStats,
  days: DaysSummary,
): number {
  switch (achievement.metric) {
    case 'mastered':
      return safeCount(stats.mastered);
    case 'streak':
      return safeCount(stats.streak);
    case 'bestStreak':
      return safeCount(stats.bestStreak);
    case 'xp':
      return safeCount(stats.xp);
    case 'reviews':
      return days.reviews;
    case 'days':
      return days.activeDays;
    case 'favorites':
      return progress.favorites.length;
    case 'accuracy': {
      // Пока не набрано достаточно повторений, точность ничего не значит.
      const minReviews = achievement.minReviews ?? 0;
      if (days.reviews < minReviews) return 0;
      return safeCount(stats.accuracy);
    }
  }
}

function buildStatus(
  achievement: Achievement,
  progress: ProgressData,
  stats: OverallStats,
  days: DaysSummary,
  unlockedIds: ReadonlySet<string>,
): AchievementStatus {
  // Защита от некорректного target в данных: в каталоге все цели положительные.
  const target = Number.isFinite(achievement.target) && achievement.target > 0 ? achievement.target : 1;
  const raw = metricValue(achievement, progress, stats, days);
  const value = clamp(raw, 0, target);
  const ratio = clamp(value / target, 0, 1);
  // Ранее открытое достижение остаётся открытым, даже если метрика просела.
  const unlocked = unlockedIds.has(achievement.id) || raw >= target;

  return { ...achievement, unlocked, value, ratio };
}

/**
 * Считает статусы по прогрессу. Учитывает только достижения из ACHIEVEMENTS;
 * value и ratio клампятся (value — в 0..target, ratio — в 0..1).
 * Посторонние id в progress.achievements игнорируются.
 */
export function achievementStatuses(
  progress: ProgressData,
  stats: OverallStats,
  now: number,
): AchievementStatus[] {
  // now не участвует в расчёте: серия уже учтена в stats, а активность — в progress.days.
  // Параметр оставлен в API, чтобы вызывающий код передавал единый момент времени.
  void now;

  const days = summarizeDays(progress.days);
  const unlockedIds = new Set(progress.achievements);

  return ACHIEVEMENTS.map((achievement) => buildStatus(achievement, progress, stats, days, unlockedIds));
}

/**
 * Возвращает новый ProgressData с добавленными id открытых достижений
 * и список ТОЛЬКО новых открытий (для показа тоста/попапа).
 * Не мутирует вход: остальные поля, включая settings, переходят по ссылке.
 * Чужие id в progress.achievements сохраняются как есть и не показываются в статусах.
 */
export function syncAchievements(
  progress: ProgressData,
  stats: OverallStats,
  now: number,
): { progress: ProgressData; unlocked: Achievement[] } {
  const statuses = achievementStatuses(progress, stats, now);
  const alreadyUnlocked = new Set(progress.achievements);

  const newIds: string[] = [];
  for (const status of statuses) {
    if (status.unlocked && !alreadyUnlocked.has(status.id)) newIds.push(status.id);
  }

  // Новые открытия — чистые Achievement в порядке каталога, без полей статуса.
  const unlocked: Achievement[] = [];
  for (const achievement of ACHIEVEMENTS) {
    if (newIds.includes(achievement.id)) unlocked.push({ ...achievement });
  }

  const nextProgress: ProgressData = {
    ...progress,
    achievements: [...progress.achievements, ...newIds],
  };

  return { progress: nextProgress, unlocked };
}
