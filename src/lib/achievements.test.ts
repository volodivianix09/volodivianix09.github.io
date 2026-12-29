import { describe, expect, it } from 'vitest';
import type { CardState, DayStat, ProgressData } from '../types';
import {
  ACHIEVEMENTS,
  achievementStatuses,
  syncAchievements,
  type Achievement,
  type AchievementIcon,
  type AchievementStatus,
} from './achievements';
import { dayKey, overallStats, type OverallStats } from './stats';
import { createDefaultProgress } from './storage';

const NOW = new Date(2026, 4, 20, 12, 0, 0).getTime();
const TOTAL_WORDS = 5040;
const TODAY = dayKey(NOW);

const ALL_METRICS: readonly Achievement['metric'][] = [
  'mastered',
  'streak',
  'bestStreak',
  'xp',
  'reviews',
  'days',
  'favorites',
  'accuracy',
];

const ALL_ICONS: readonly AchievementIcon[] = [
  'spark',
  'flame',
  'book',
  'target',
  'bolt',
  'crown',
  'star',
  'calendar',
  'heart',
  'trophy',
];

function makeProgress(over: Partial<ProgressData> = {}): ProgressData {
  return { ...createDefaultProgress(), ...over };
}

function statsOf(progress: ProgressData): OverallStats {
  return overallStats(progress, NOW, TOTAL_WORDS);
}

function zeroStats(over: Partial<OverallStats> = {}): OverallStats {
  return {
    totalWords: TOTAL_WORDS,
    reviewed: 0,
    mastered: 0,
    learning: 0,
    fresh: TOTAL_WORDS,
    accuracy: 0,
    streak: 0,
    bestStreak: 0,
    xp: 0,
    todayReviewed: 0,
    dailyGoal: 20,
    goalReached: false,
    ...over,
  };
}

function masteredCard(id: string): CardState {
  return {
    wordId: id,
    reps: 5,
    lapses: 0,
    interval: 60,
    ease: 2.6,
    dueAt: NOW,
    lastReviewedAt: NOW,
    phase: 'mastered',
  };
}

function masteredCards(count: number): Record<string, CardState> {
  const cards: Record<string, CardState> = {};
  for (let i = 0; i < count; i++) {
    cards[`w-${i}`] = masteredCard(`w-${i}`);
  }
  return cards;
}

function withMastered(count: number): ProgressData {
  return makeProgress({ cards: masteredCards(count) });
}

function dayStat(reviewed: number, known: number, xp = 0): DayStat {
  return { reviewed, known, learned: Math.max(0, reviewed - known), xp };
}

/** Локальная дата на `offset` дней раньше NOW в формате YYYY-MM-DD. */
function dayKeyAgo(offset: number): string {
  const base = new Date(NOW);
  return dayKey(new Date(base.getFullYear(), base.getMonth(), base.getDate() - offset).getTime());
}

/** Дни подряд, заканчивая сегодняшним (offset 0 — сегодня). */
function consecutiveDays(count: number, reviewed = 10, known = 10, xp = 10): Record<string, DayStat> {
  const days: Record<string, DayStat> = {};
  for (let i = 0; i < count; i++) {
    days[dayKeyAgo(i)] = dayStat(reviewed, known, xp);
  }
  return days;
}

/** Дни с промежутком в один день (серия не растёт, но активных дней много). */
function spacedDays(count: number, reviewed = 5, known = 4, xp = 10): Record<string, DayStat> {
  const days: Record<string, DayStat> = {};
  for (let i = 0; i < count; i++) {
    days[dayKeyAgo(i * 2)] = dayStat(reviewed, known, xp);
  }
  return days;
}

function statusOf(statuses: readonly AchievementStatus[], id: string): AchievementStatus {
  const found = statuses.find((status) => status.id === id);
  if (!found) throw new Error(`В статусах нет достижения «${id}»`);
  return found;
}

function expectProgress(status: AchievementStatus, unlocked: boolean, value: number, ratio: number): void {
  expect(status.unlocked).toBe(unlocked);
  expect(status.value).toBeCloseTo(value, 10);
  expect(status.ratio).toBeCloseTo(ratio, 10);
  expect(status.ratio).toBeGreaterThanOrEqual(0);
  expect(status.ratio).toBeLessThanOrEqual(1);
}

describe('achievements: каталог', () => {
  it('12–14 достижений с уникальными id и корректными полями', () => {
    expect(ACHIEVEMENTS.length).toBeGreaterThanOrEqual(12);
    expect(ACHIEVEMENTS.length).toBeLessThanOrEqual(14);

    const ids = ACHIEVEMENTS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ACHIEVEMENTS.length);

    for (const a of ACHIEVEMENTS) {
      expect(a.id).toMatch(/^[a-z0-9-]+$/);
      expect(a.title.trim().length).toBeGreaterThan(0);
      expect(a.description.trim().length).toBeGreaterThan(0);
      expect(ALL_ICONS).toContain(a.icon);
      expect(Number.isFinite(a.target)).toBe(true);
      expect(a.target).toBeGreaterThan(0);
      if (a.minReviews !== undefined) {
        expect(Number.isInteger(a.minReviews)).toBe(true);
        expect(a.minReviews).toBeGreaterThan(0);
      }
    }
  });

  it('покрывает все типы метрик, у accuracy задан minReviews', () => {
    const metrics = new Set(ACHIEVEMENTS.map((a) => a.metric));
    expect(metrics).toEqual(new Set(ALL_METRICS));

    for (const a of ACHIEVEMENTS) {
      if (a.metric === 'accuracy') {
        expect(a.minReviews).toBeGreaterThan(0);
      } else {
        expect(a.minReviews).toBeUndefined();
      }
    }
  });

  it('содержит ключевые рубежи словаря и серий', () => {
    const masteredTargets = ACHIEVEMENTS.filter((a) => a.metric === 'mastered').map((a) => a.target);
    expect(masteredTargets).toEqual(expect.arrayContaining([1, 10, 100, 500, 5040]));

    const streakTargets = ACHIEVEMENTS.filter(
      (a) => a.metric === 'streak' || a.metric === 'bestStreak',
    ).map((a) => a.target);
    expect(streakTargets).toEqual(expect.arrayContaining([3, 7, 30]));

    const titles = ACHIEVEMENTS.map((a) => a.title);
    expect(titles).toEqual(
      expect.arrayContaining([
        'Первые шаги',
        'Разогрев',
        'Сотня',
        'Полтысячи',
        'Серия 3',
        'Неделя подряд',
        'Месяц дисциплины',
        'Тысяча XP',
        'Пять тысяч XP',
        'Марафонец',
        'Снайпер',
        'Коллекционер',
        'Постоянство',
        'Вершина',
      ]),
    );
  });
});

describe('achievements: статусы по метрикам', () => {
  it('на пустом прогрессе все достижения закрыты с нулевым прогрессом', () => {
    const progress = makeProgress();
    const statuses = achievementStatuses(progress, statsOf(progress), NOW);

    expect(statuses).toHaveLength(ACHIEVEMENTS.length);
    expect(statuses.map((s) => s.id)).toEqual(ACHIEVEMENTS.map((a) => a.id));

    for (const status of statuses) {
      expect(status.unlocked).toBe(false);
      expect(status.value).toBe(0);
      expect(status.ratio).toBe(0);
    }
  });

  it('mastered: «Первые шаги» → «Разогрев» → «Сотня» → «Полтысячи» → «Вершина»', () => {
    const p1 = withMastered(1);
    const s1 = achievementStatuses(p1, statsOf(p1), NOW);
    expectProgress(statusOf(s1, 'first-steps'), true, 1, 1);
    expectProgress(statusOf(s1, 'warmup'), false, 1, 1 / 10);
    expectProgress(statusOf(s1, 'hundred'), false, 1, 1 / 100);
    expectProgress(statusOf(s1, 'half-thousand'), false, 1, 1 / 500);
    expectProgress(statusOf(s1, 'top'), false, 1, 1 / 5040);

    const p10 = withMastered(10);
    const s10 = achievementStatuses(p10, statsOf(p10), NOW);
    expectProgress(statusOf(s10, 'first-steps'), true, 1, 1);
    expectProgress(statusOf(s10, 'warmup'), true, 10, 1);
    expectProgress(statusOf(s10, 'hundred'), false, 10, 0.1);

    const p100 = withMastered(100);
    const s100 = achievementStatuses(p100, statsOf(p100), NOW);
    expectProgress(statusOf(s100, 'warmup'), true, 10, 1); // value клампится к target
    expectProgress(statusOf(s100, 'hundred'), true, 100, 1);
    expectProgress(statusOf(s100, 'half-thousand'), false, 100, 0.2);
    expectProgress(statusOf(s100, 'top'), false, 100, 100 / 5040);

    const p500 = withMastered(500);
    const s500 = achievementStatuses(p500, statsOf(p500), NOW);
    expectProgress(statusOf(s500, 'hundred'), true, 100, 1);
    expectProgress(statusOf(s500, 'half-thousand'), true, 500, 1);
    expectProgress(statusOf(s500, 'top'), false, 500, 500 / 5040);

    const pAll = withMastered(5040);
    const sAll = achievementStatuses(pAll, statsOf(pAll), NOW);
    expectProgress(statusOf(sAll, 'half-thousand'), true, 500, 1);
    expectProgress(statusOf(sAll, 'top'), true, 5040, 1);
  });

  it('streak: «Серия 3» и «Неделя подряд» растут с текущей серией', () => {
    const p3 = makeProgress({ days: consecutiveDays(3) });
    const s3 = achievementStatuses(p3, statsOf(p3), NOW);
    expectProgress(statusOf(s3, 'streak-3'), true, 3, 1);
    expectProgress(statusOf(s3, 'week-streak'), false, 3, 3 / 7);
    expectProgress(statusOf(s3, 'month-discipline'), false, 3, 0.1);

    const p4 = makeProgress({ days: consecutiveDays(4) });
    const s4 = achievementStatuses(p4, statsOf(p4), NOW);
    expectProgress(statusOf(s4, 'streak-3'), true, 3, 1);
    expectProgress(statusOf(s4, 'week-streak'), false, 4, 4 / 7);

    const p7 = makeProgress({ days: consecutiveDays(7) });
    const s7 = achievementStatuses(p7, statsOf(p7), NOW);
    expectProgress(statusOf(s7, 'streak-3'), true, 3, 1);
    expectProgress(statusOf(s7, 'week-streak'), true, 7, 1);
    expectProgress(statusOf(s7, 'month-discipline'), false, 7, 7 / 30);

    const p30 = makeProgress({ days: consecutiveDays(30) });
    const s30 = achievementStatuses(p30, statsOf(p30), NOW);
    expectProgress(statusOf(s30, 'streak-3'), true, 3, 1);
    expectProgress(statusOf(s30, 'week-streak'), true, 7, 1);
    expectProgress(statusOf(s30, 'month-discipline'), true, 30, 1);
    // 30 дней занятий — открывается и «Постоянство».
    expectProgress(statusOf(s30, 'consistency'), true, 30, 1);
  });

  it('bestStreak: «Месяц дисциплины» опирается на рекорд, а не на текущую серию', () => {
    // 20 дней подряд, закончившихся 10 дней назад: текущая серия 0, рекорд 20.
    const days: Record<string, DayStat> = {};
    for (let i = 10; i < 30; i++) {
      days[dayKeyAgo(i)] = dayStat(5, 4, 50);
    }

    const p20 = makeProgress({ days, bestStreak: 20 });
    const stats20 = statsOf(p20);
    expect(stats20.streak).toBe(0);
    expect(stats20.bestStreak).toBe(20);
    const s20 = achievementStatuses(p20, stats20, NOW);
    expectProgress(statusOf(s20, 'streak-3'), false, 0, 0);
    expectProgress(statusOf(s20, 'week-streak'), false, 0, 0);
    expectProgress(statusOf(s20, 'month-discipline'), false, 20, 20 / 30);

    // Рекорд 30 при нулевой текущей серии уже открывает достижение.
    const p30 = makeProgress({ days, bestStreak: 30 });
    const s30 = achievementStatuses(p30, statsOf(p30), NOW);
    expectProgress(statusOf(s30, 'month-discipline'), true, 30, 1);
    expectProgress(statusOf(s30, 'streak-3'), false, 0, 0);
    expectProgress(statusOf(s30, 'week-streak'), false, 0, 0);

    // Рекорд выше цели клампится.
    const p45 = makeProgress({ days, bestStreak: 45 });
    const s45 = achievementStatuses(p45, statsOf(p45), NOW);
    expectProgress(statusOf(s45, 'month-discipline'), true, 30, 1);
  });

  it('xp: «Тысяча XP» и «Пять тысяч XP» считаются по сумме дней', () => {
    const p999 = makeProgress({ days: { [TODAY]: dayStat(50, 45, 999) } });
    const s999 = achievementStatuses(p999, statsOf(p999), NOW);
    expectProgress(statusOf(s999, 'xp-1000'), false, 999, 0.999);
    expectProgress(statusOf(s999, 'xp-5000'), false, 999, 999 / 5000);

    const p1000 = makeProgress({ days: { [TODAY]: dayStat(100, 90, 1000) } });
    const s1000 = achievementStatuses(p1000, statsOf(p1000), NOW);
    expectProgress(statusOf(s1000, 'xp-1000'), true, 1000, 1);
    expectProgress(statusOf(s1000, 'xp-5000'), false, 1000, 0.2);

    const p5000 = makeProgress({
      days: { [TODAY]: dayStat(100, 90, 2600), [dayKeyAgo(1)]: dayStat(100, 90, 2400) },
    });
    const s5000 = achievementStatuses(p5000, statsOf(p5000), NOW);
    expectProgress(statusOf(s5000, 'xp-1000'), true, 1000, 1);
    expectProgress(statusOf(s5000, 'xp-5000'), true, 5000, 1);

    // XP сверх цели клампится к target.
    const p7500 = makeProgress({ days: { [TODAY]: dayStat(100, 90, 7500) } });
    const s7500 = achievementStatuses(p7500, statsOf(p7500), NOW);
    expectProgress(statusOf(s7500, 'xp-5000'), true, 5000, 1);
  });

  it('reviews: «Марафонец» — 1000 повторений суммой по дням', () => {
    const p999 = makeProgress({
      days: { [dayKeyAgo(2)]: dayStat(600, 500, 100), [dayKeyAgo(1)]: dayStat(399, 300, 100) },
    });
    const s999 = achievementStatuses(p999, statsOf(p999), NOW);
    expectProgress(statusOf(s999, 'marathon'), false, 999, 0.999);

    const p1000 = makeProgress({
      days: { [dayKeyAgo(2)]: dayStat(600, 500, 100), [dayKeyAgo(1)]: dayStat(400, 300, 100) },
    });
    const s1000 = achievementStatuses(p1000, statsOf(p1000), NOW);
    expectProgress(statusOf(s1000, 'marathon'), true, 1000, 1);

    const p1200 = makeProgress({ days: { [dayKeyAgo(2)]: dayStat(1200, 900, 100) } });
    const s1200 = achievementStatuses(p1200, statsOf(p1200), NOW);
    expectProgress(statusOf(s1200, 'marathon'), true, 1000, 1);
  });

  it('days: «Постоянство» — 30 дней с повторениями, не обязательно подряд', () => {
    const p29 = makeProgress({
      days: { ...spacedDays(29), [dayKeyAgo(100)]: dayStat(0, 0, 0) },
    });
    const s29 = achievementStatuses(p29, statsOf(p29), NOW);
    expectProgress(statusOf(s29, 'consistency'), false, 29, 29 / 30);

    const p30 = makeProgress({
      days: { ...spacedDays(30), [dayKeyAgo(100)]: dayStat(0, 0, 0) },
    });
    const s30 = achievementStatuses(p30, statsOf(p30), NOW);
    expectProgress(statusOf(s30, 'consistency'), true, 30, 1);

    const pZero = makeProgress({ days: { [TODAY]: dayStat(0, 0, 0) } });
    const sZero = achievementStatuses(pZero, statsOf(pZero), NOW);
    expectProgress(statusOf(sZero, 'consistency'), false, 0, 0);
    // Дни без повторений не дают серии.
    expectProgress(statusOf(sZero, 'streak-3'), false, 0, 0);
  });

  it('favorites: «Коллекционер» — 20 избранных слов', () => {
    const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => `w-${i}`);

    const p19 = makeProgress({ favorites: ids(19) });
    expectProgress(statusOf(achievementStatuses(p19, statsOf(p19), NOW), 'collector'), false, 19, 0.95);

    const p20 = makeProgress({ favorites: ids(20) });
    expectProgress(statusOf(achievementStatuses(p20, statsOf(p20), NOW), 'collector'), true, 20, 1);

    const p25 = makeProgress({ favorites: ids(25) });
    expectProgress(statusOf(achievementStatuses(p25, statsOf(p25), NOW), 'collector'), true, 20, 1);
  });

  it('accuracy: «Снайпер» требует точность ≥ 90% и минимум 100 повторений', () => {
    const sniperOf = (reviewed: number, known: number): AchievementStatus => {
      const p = makeProgress({ days: { [TODAY]: dayStat(reviewed, known, 0) } });
      return statusOf(achievementStatuses(p, statsOf(p), NOW), 'sniper');
    };

    // Нет повторений — нет и точности.
    expectProgress(sniperOf(0, 0), false, 0, 0);

    // 99 повторений при 100% — порог minReviews ещё не достигнут.
    expectProgress(sniperOf(99, 99), false, 0, 0);

    // Ровно 100 повторений и ровно 90% — достижение открыто.
    expectProgress(sniperOf(100, 90), true, 0.9, 1);

    // 100 повторений и 89% — ещё закрыто, прогресс — доля от целевой точности.
    expectProgress(sniperOf(100, 89), false, 0.89, 0.89 / 0.9);

    // Точность выше цели клампится к 0.9.
    const over = sniperOf(200, 190);
    expectProgress(over, true, 0.9, 1);
    expect(over.value).toBeLessThanOrEqual(over.target);

    // Много повторений и 90% — открыто.
    expectProgress(sniperOf(500, 450), true, 0.9, 1);
  });

  it('accuracy: повторения и попадания суммируются по нескольким дням', () => {
    const p = makeProgress({
      days: {
        [TODAY]: dayStat(50, 45, 0),
        [dayKeyAgo(1)]: dayStat(49, 44, 0),
      },
    });
    const s = achievementStatuses(p, statsOf(p), NOW);
    // 99 повторений — мало, несмотря на точность 89/99 ≈ 0.899.
    expectProgress(statusOf(s, 'sniper'), false, 0, 0);

    const pDone = makeProgress({
      days: {
        [TODAY]: dayStat(50, 45, 0),
        [dayKeyAgo(1)]: dayStat(50, 45, 0),
      },
    });
    const sDone = achievementStatuses(pDone, statsOf(pDone), NOW);
    expectProgress(statusOf(sDone, 'sniper'), true, 0.9, 1);
  });

  it('accuracy: при недостатке повторений и при NaN-точности «Снайпер» закрыт', () => {
    const p = makeProgress({ days: { [TODAY]: dayStat(100, 100, 0) } });
    const base = statsOf(p);
    expect(base.accuracy).toBe(1);

    const nan = achievementStatuses(p, { ...base, accuracy: Number.NaN }, NOW);
    expectProgress(statusOf(nan, 'sniper'), false, 0, 0);

    const negative = achievementStatuses(p, { ...base, accuracy: -1 }, NOW);
    expectProgress(statusOf(negative, 'sniper'), false, 0, 0);

    // Мусорная точность больше 1 клампится к цели.
    const above = achievementStatuses(p, { ...base, accuracy: 5 }, NOW);
    expectProgress(statusOf(above, 'sniper'), true, 0.9, 1);
  });

  it('ранее открытые достижения остаются открытыми, даже если метрика просела', () => {
    // «Снайпер» открыт ранее, сейчас точность 50% на 200 повторениях; избранное опустело.
    const p = makeProgress({
      days: { [TODAY]: dayStat(200, 100, 0) },
      achievements: ['sniper', 'collector'],
    });
    const statuses = achievementStatuses(p, statsOf(p), NOW);

    const sniper = statusOf(statuses, 'sniper');
    expect(sniper.unlocked).toBe(true);
    expect(sniper.value).toBeCloseTo(0.5, 10);
    expect(sniper.ratio).toBeCloseTo(0.5 / 0.9, 10);

    const collector = statusOf(statuses, 'collector');
    expect(collector.unlocked).toBe(true);
    expect(collector.value).toBe(0);
    expect(collector.ratio).toBe(0);

    // Без записи в achievements те же метрики достижения не открывают.
    const clean = makeProgress({ days: { [TODAY]: dayStat(200, 100, 0) } });
    const cleanStatuses = achievementStatuses(clean, statsOf(clean), NOW);
    expect(statusOf(cleanStatuses, 'sniper').unlocked).toBe(false);
    expect(statusOf(cleanStatuses, 'collector').unlocked).toBe(false);
  });

  it('мусорные id в achievements игнорируются статусами и не удаляются', () => {
    const p = makeProgress({
      achievements: ['not-a-real-id', 'first-steps', '__proto__', 'constructor', 'first-steps'],
    });
    const statuses = achievementStatuses(p, statsOf(p), NOW);

    expect(statuses).toHaveLength(ACHIEVEMENTS.length);
    expect(statuses.map((s) => s.id)).toEqual(ACHIEVEMENTS.map((a) => a.id));

    // first-steps отмечен открытым в прогрессе, хотя по метрике ещё 0 освоенных слов.
    const first = statusOf(statuses, 'first-steps');
    expect(first.unlocked).toBe(true);
    expect(first.value).toBe(0);
    expect(first.ratio).toBe(0);
    // Остальные достижения не открыты.
    expect(statusOf(statuses, 'warmup').unlocked).toBe(false);
    expect(p.achievements).toEqual(['not-a-real-id', 'first-steps', '__proto__', 'constructor', 'first-steps']);
  });

  it('value и ratio клампятся при мусорных значениях статистики и дней', () => {
    const p = makeProgress({ days: { [TODAY]: dayStat(-5, -3, -100) } });
    const stats = zeroStats({
      mastered: Number.NaN,
      accuracy: 5,
      streak: -3,
      bestStreak: Number.NaN,
      xp: -500,
      todayReviewed: -5,
    });
    const statuses = achievementStatuses(p, stats, NOW);

    for (const status of statuses) {
      expect(Number.isFinite(status.value)).toBe(true);
      expect(status.value).toBeGreaterThanOrEqual(0);
      expect(status.value).toBeLessThanOrEqual(status.target);
      expect(Number.isFinite(status.ratio)).toBe(true);
      expect(status.ratio).toBeGreaterThanOrEqual(0);
      expect(status.ratio).toBeLessThanOrEqual(1);
    }

    expectProgress(statusOf(statuses, 'first-steps'), false, 0, 0);
    expectProgress(statusOf(statuses, 'streak-3'), false, 0, 0);
    expectProgress(statusOf(statuses, 'month-discipline'), false, 0, 0);
    expectProgress(statusOf(statuses, 'xp-1000'), false, 0, 0);
    // Отрицательный reviewed не уменьшает счётчики и не считается активным днём.
    expectProgress(statusOf(statuses, 'marathon'), false, 0, 0);
    expectProgress(statusOf(statuses, 'consistency'), false, 0, 0);
    // accuracy = 5, но повторений 0 < minReviews — «Снайпер» закрыт.
    expectProgress(statusOf(statuses, 'sniper'), false, 0, 0);
  });

  it('не мутирует вход и возвращает новые объекты статусов', () => {
    const progress = makeProgress({ cards: masteredCards(10), achievements: ['first-steps'] });
    const settings = Object.freeze({ ...progress.settings });
    const frozen: ProgressData = Object.freeze({ ...progress, settings });
    const stats = Object.freeze(statsOf(frozen));
    const snapshot = { ...frozen, achievements: [...frozen.achievements] };

    const statuses = achievementStatuses(frozen, stats, NOW);
    expect(statuses).toHaveLength(ACHIEVEMENTS.length);
    expect(frozen).toEqual(snapshot);

    for (const status of statuses) {
      const original = ACHIEVEMENTS.find((a) => a.id === status.id);
      expect(original).toBeDefined();
      expect(status).not.toBe(original);
      const originalKeys = Object.keys(original ?? {});
      expect(Object.keys(status).sort()).toEqual([...originalKeys, 'ratio', 'unlocked', 'value'].sort());
    }
    // Статус содержит поля достижения без искажений.
    const warmup = statusOf(statuses, 'warmup');
    expect(warmup.title).toBe('Разогрев');
    expect(warmup.target).toBe(10);
    expect(warmup.metric).toBe('mastered');
    expect(warmup.unlocked).toBe(true);
    expect(warmup.value).toBe(10);
    expect(warmup.ratio).toBe(1);
  });
});

describe('achievements: syncAchievements', () => {
  it('на пустом прогрессе ничего не открывает и возвращает новый объект', () => {
    const progress = makeProgress();
    const result = syncAchievements(progress, statsOf(progress), NOW);

    expect(result.unlocked).toEqual([]);
    expect(result.progress).not.toBe(progress);
    expect(result.progress.achievements).toEqual([]);
    expect(result.progress.achievements).not.toBe(progress.achievements);
    expect(result.progress).toEqual(progress);
    expect(progress.achievements).toEqual([]);
  });

  it('добавляет id открытых достижений и возвращает только новые', () => {
    const progress = withMastered(10);
    const result = syncAchievements(progress, statsOf(progress), NOW);

    expect(result.unlocked.map((a) => a.id)).toEqual(['first-steps', 'warmup']);
    expect(result.progress.achievements).toEqual(['first-steps', 'warmup']);
    // Исходный прогресс не изменился.
    expect(progress.achievements).toEqual([]);

    // Возвращённые достижения — чистые Achievement без полей статуса.
    for (const a of result.unlocked) {
      expect(Object.keys(a).sort()).toEqual(['description', 'icon', 'id', 'metric', 'target', 'title']);
      const original = ACHIEVEMENTS.find((item) => item.id === a.id);
      expect(a).toEqual(original);
      expect(a).not.toBe(original);
    }
  });

  it('открывает несколько достижений разных метрик за один вызов в порядке каталога', () => {
    // 100 освоенных слов, 7 дней подряд по 100 повторений (700 всего) и 150 XP в день (1050 всего).
    const progress = makeProgress({
      cards: masteredCards(100),
      days: consecutiveDays(7, 100, 100, 150),
    });
    const result = syncAchievements(progress, statsOf(progress), NOW);

    expect(result.unlocked.map((a) => a.id)).toEqual([
      'first-steps',
      'warmup',
      'hundred',
      'streak-3',
      'week-streak',
      'xp-1000',
      'sniper',
    ]);
    expect(result.progress.achievements).toEqual([
      'first-steps',
      'warmup',
      'hundred',
      'streak-3',
      'week-streak',
      'xp-1000',
      'sniper',
    ]);
    expect(progress.achievements).toEqual([]);
  });

  it('повторный вызов не открывает достижения заново', () => {
    const progress = withMastered(10);
    const first = syncAchievements(progress, statsOf(progress), NOW);
    expect(first.unlocked.map((a) => a.id)).toEqual(['first-steps', 'warmup']);

    const saved = first.progress;
    const second = syncAchievements(saved, statsOf(saved), NOW);

    expect(second.unlocked).toEqual([]);
    expect(second.progress.achievements).toEqual(['first-steps', 'warmup']);
    expect(second.progress).not.toBe(saved);
    expect(second.progress.achievements).not.toBe(saved.achievements);
    expect(saved.achievements).toEqual(['first-steps', 'warmup']);
  });

  it('ранее открытое достижение не открывается повторно, даже если метрика уже ниже цели', () => {
    const progress = makeProgress({
      days: { [TODAY]: dayStat(200, 100, 0) },
      achievements: ['sniper'],
    });
    const result = syncAchievements(progress, statsOf(progress), NOW);

    expect(result.unlocked).toEqual([]);
    expect(result.progress.achievements).toEqual(['sniper']);
  });

  it('мусорные id сохраняются, дубли не появляются, новые id добавляются в конец', () => {
    const progress = makeProgress({
      cards: masteredCards(10),
      achievements: ['unknown-id', 'first-steps', 'first-steps'],
    });
    const result = syncAchievements(progress, statsOf(progress), NOW);

    // first-steps уже записан (и подтверждён метрикой), новый только warmup.
    expect(result.unlocked.map((a) => a.id)).toEqual(['warmup']);
    expect(result.progress.achievements).toEqual(['unknown-id', 'first-steps', 'first-steps', 'warmup']);
    expect(progress.achievements).toEqual(['unknown-id', 'first-steps', 'first-steps']);

    // Повторная синхронизация ничего не добавляет и не плодит дубли.
    const again = syncAchievements(result.progress, statsOf(result.progress), NOW);
    expect(again.unlocked).toEqual([]);
    expect(again.progress.achievements).toEqual(['unknown-id', 'first-steps', 'first-steps', 'warmup']);
  });

  it('не мутирует замороженный вход и не трогает settings, cards, days и favorites', () => {
    const base = withMastered(10);
    const achievements = ['legacy-id', 'first-steps'];
    const settings = Object.freeze({ ...base.settings });
    const frozen: ProgressData = {
      ...base,
      settings,
      achievements,
    };
    Object.freeze(achievements);
    Object.freeze(frozen);

    const stats = statsOf(frozen);
    const result = syncAchievements(frozen, stats, NOW);

    expect(result.unlocked.map((a) => a.id)).toEqual(['warmup']);
    expect(result.progress.achievements).toEqual(['legacy-id', 'first-steps', 'warmup']);
    expect(result.progress).not.toBe(frozen);
    expect(result.progress.achievements).not.toBe(achievements);

    // Вход остался нетронутым.
    expect(achievements).toEqual(['legacy-id', 'first-steps']);
    expect(frozen.achievements).toBe(achievements);
    expect(frozen.achievements).toEqual(['legacy-id', 'first-steps']);

    // Остальные поля перешли по ссылке и не изменились.
    expect(result.progress.settings).toBe(settings);
    expect(result.progress.cards).toBe(frozen.cards);
    expect(result.progress.days).toBe(frozen.days);
    expect(result.progress.favorites).toBe(frozen.favorites);
    expect(result.progress.bestStreak).toBe(frozen.bestStreak);
    expect(result.progress.version).toBe(1);
    expect(result.progress.settings).toEqual(settings);
  });

  it('открытие по каждому типу метрики добавляет ровно свой id', () => {
    const p = makeProgress({
      cards: masteredCards(1),
      days: {
        ...consecutiveDays(3, 100, 100, 350),
      },
      favorites: Array.from({ length: 20 }, (_, i) => `fav-${i}`),
      achievements: [],
    });
    // 3 дня подряд по 100 повторений (300 всего) и 350 XP в день (1050 всего):
    // mastered 1 → first-steps; streak 3 → streak-3; xp 1050 → xp-1000;
    // days 3; favorites 20 → collector; accuracy 1.0 при 300 повторениях → sniper.
    const result = syncAchievements(p, statsOf(p), NOW);
    expect(result.unlocked.map((a) => a.id)).toEqual([
      'first-steps',
      'streak-3',
      'xp-1000',
      'sniper',
      'collector',
    ]);
    expect(result.progress.achievements).toEqual([
      'first-steps',
      'streak-3',
      'xp-1000',
      'sniper',
      'collector',
    ]);
  });
});
