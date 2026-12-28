import { describe, expect, it } from 'vitest';
import { TOPICS } from '../data/topics';
import type {
  CardState,
  DayStat,
  ProgressData,
  SwipeDir,
  TopicId,
  Word,
} from '../types';
import {
  activity,
  currentStreak,
  dayKey,
  overallStats,
  recordReview,
  topicBreakdown,
  type OverallStats,
} from './stats';
import { DAY_MS, newCardState, schedule } from './srs';
import { createDefaultProgress, defaultSettings } from './storage';

const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'] as const;

/** Локальная дата (месяц 1–12) → timestamp. */
function at(year: number, month: number, day: number, hour = 12, minute = 0): number {
  return new Date(year, month - 1, day, hour, minute, 0, 0).getTime();
}

function dayStat(reviewed: number, known = 0, learned = 0, xp = 0): DayStat {
  return { reviewed, known, learned, xp };
}

/** Карточка, прогнанная через schedule указанной последовательностью свайпов. */
function cardVia(wordId: string, dirs: readonly SwipeDir[], start = at(2026, 1, 1)): CardState {
  let state: CardState | undefined;
  let now = start;
  for (const dir of dirs) {
    const outcome = schedule(state, wordId, dir, now);
    state = outcome.state;
    now += outcome.state.interval * DAY_MS + 60_000;
  }
  return state as CardState;
}

function makeWord(id: string, topic: TopicId): Word {
  return {
    id,
    en: id,
    ru: `ru-${id}`,
    pos: 'noun',
    level: 'A1',
    topic,
    ipa: '',
    exampleEn: 'Example.',
    exampleRu: 'Пример.',
  };
}

describe('stats: dayKey', () => {
  it('форматирует локальную дату с ведущими нулями', () => {
    expect(dayKey(at(2026, 1, 5))).toBe('2026-01-05');
    expect(dayKey(at(2026, 12, 31))).toBe('2026-12-31');
    expect(dayKey(at(2025, 11, 9, 0, 5))).toBe('2025-11-09');
    expect(dayKey(at(2026, 3, 7, 0, 0))).toBe('2026-03-07');
    expect(dayKey(at(2026, 3, 7, 23, 59))).toBe('2026-03-07');
  });
});

describe('stats: currentStreak', () => {
  const now = at(2026, 3, 10, 12);

  it('пустая история и дни без повторений дают 0', () => {
    expect(currentStreak({}, now)).toBe(0);
    expect(currentStreak({ '2026-03-10': dayStat(0, 0, 0, 0) }, now)).toBe(0);
  });

  it('только сегодняшние повторения → 1', () => {
    expect(currentStreak({ '2026-03-10': dayStat(1, 1, 0, 10) }, now)).toBe(1);
  });

  it('считает подряд идущие дни, заканчивающиеся сегодня', () => {
    const days = {
      '2026-03-08': dayStat(5),
      '2026-03-09': dayStat(3),
      '2026-03-10': dayStat(1),
    };
    expect(currentStreak(days, now)).toBe(3);
  });

  it('если сегодня повторений ещё не было, серия вчерашнего дня сохраняется', () => {
    const days = {
      '2026-03-08': dayStat(2),
      '2026-03-09': dayStat(4),
    };
    expect(currentStreak(days, now)).toBe(2);
    // Явная запись с reviewed: 0 за сегодня не обрывает вчерашнюю серию.
    expect(currentStreak({ ...days, '2026-03-10': dayStat(0) }, now)).toBe(2);
  });

  it('пропуск в середине обрывает серию', () => {
    // Сегодня и позавчера, вчера пропущено → 1.
    expect(
      currentStreak({ '2026-03-08': dayStat(2), '2026-03-10': dayStat(1) }, now),
    ).toBe(1);
    // Вчера и 3 дня назад, позавчера пропущено → 1.
    expect(
      currentStreak({ '2026-03-07': dayStat(2), '2026-03-09': dayStat(1) }, now),
    ).toBe(1);
  });

  it('если повторений нет ни сегодня, ни вчера → 0, даже если раньше были', () => {
    expect(
      currentStreak({ '2026-03-07': dayStat(5), '2026-03-08': dayStat(4) }, now),
    ).toBe(0);
  });

  it('корректно проходит через границу месяца (не leap-год)', () => {
    const nowMar2 = at(2026, 3, 2, 9);
    const days = {
      '2026-02-27': dayStat(1),
      '2026-02-28': dayStat(1),
      '2026-03-01': dayStat(1),
      '2026-03-02': dayStat(1),
    };
    expect(currentStreak(days, nowMar2)).toBe(4);
    // Без 27 февраля — 3 дня: 28.02, 01.03, 02.03.
    const withoutFeb27: Record<string, DayStat> = { ...days };
    delete withoutFeb27['2026-02-27'];
    expect(currentStreak(withoutFeb27, nowMar2)).toBe(3);
  });

  it('корректно проходит через границу года (включая серию без повтора 1 января)', () => {
    const nowJan1 = at(2026, 1, 1, 10);
    const days = {
      '2025-12-30': dayStat(2),
      '2025-12-31': dayStat(3),
      '2026-01-01': dayStat(1),
    };
    expect(currentStreak(days, nowJan1)).toBe(3);
    const noJan1 = { '2025-12-30': dayStat(2), '2025-12-31': dayStat(3) };
    expect(currentStreak(noJan1, nowJan1)).toBe(2);
  });

  it('учитывает 29 февраля високосного года', () => {
    const nowLeap = at(2024, 3, 1, 10);
    const days = {
      '2024-02-28': dayStat(1),
      '2024-02-29': dayStat(1),
      '2024-03-01': dayStat(1),
    };
    expect(currentStreak(days, nowLeap)).toBe(3);
  });
});

describe('stats: recordReview', () => {
  it('возвращает новый ProgressData и не мутирует исходный', () => {
    const start = createDefaultProgress();
    const first = recordReview(start, 'alpha', 'know', at(2026, 3, 9, 10));
    const before = structuredClone(first.progress);
    const now = at(2026, 3, 10, 10);

    const { progress: next, outcome } = recordReview(first.progress, 'alpha', 'know', now);

    expect(first.progress).toEqual(before);
    expect(next).not.toBe(first.progress);
    expect(next.cards).not.toBe(first.progress.cards);
    expect(next.days).not.toBe(first.progress.days);
    expect(next.cards.alpha).toBe(outcome.state);
    expect(outcome).toEqual(schedule(before.cards.alpha, 'alpha', 'know', now));

    // Глубокая копия изменённых частей: мутация результата не задевает исходник.
    next.days['2026-03-10'].reviewed = 999;
    next.settings.dailyGoal = 200;
    expect(first.progress.days['2026-03-10']).toBeUndefined();
    expect(first.progress.settings.dailyGoal).toBe(20);
  });

  it('первый свайп создаёт карточку и запись дня', () => {
    const now = at(2026, 3, 10, 10);
    const { progress, outcome } = recordReview(createDefaultProgress(), 'alpha', 'know', now);

    expect(outcome.state).toMatchObject({
      wordId: 'alpha',
      reps: 1,
      interval: 1,
      phase: 'review',
      dueAt: now + DAY_MS,
    });
    expect(outcome.xp).toBe(10);
    expect(progress.cards.alpha).toEqual(outcome.state);
    expect(progress.days['2026-03-10']).toEqual({ reviewed: 1, known: 1, learned: 0, xp: 10 });
    expect(progress.bestStreak).toBe(1);
    expect(progress.settings).toEqual(defaultSettings());
  });

  it('накапливает статистику дня: know → know → learn', () => {
    const now = at(2026, 3, 10, 15);
    let progress = createDefaultProgress();
    const xps: number[] = [];
    for (const dir of ['know', 'know', 'learn'] as const) {
      const res = recordReview(progress, 'alpha', dir, now);
      progress = res.progress;
      xps.push(res.outcome.xp);
    }
    expect(xps).toEqual([10, 10, 2]);
    expect(progress.days['2026-03-10']).toEqual({
      reviewed: 3,
      known: 2,
      learned: 1,
      xp: 22,
    });
    expect(progress.cards.alpha.phase).toBe('learning');
    expect(progress.cards.alpha.lapses).toBe(1);
    expect(progress.cards.alpha.lastReviewedAt).toBe(now);
  });

  it('не трогает другие карточки, другие дни и настройки', () => {
    const progress: ProgressData = {
      ...createDefaultProgress(),
      cards: { other: cardVia('other', ['know'], at(2026, 3, 1)) },
      days: { '2026-03-09': dayStat(4, 3, 1, 50) },
      bestStreak: 7,
      settings: { ...defaultSettings(), dailyGoal: 30, theme: 'dark', direction: 'ru-en' },
    };
    const snapshot = structuredClone(progress);
    const { progress: next } = recordReview(progress, 'fresh', 'learn', at(2026, 3, 10, 11));

    expect(next.cards.other).toEqual(snapshot.cards.other);
    expect(next.days['2026-03-09']).toEqual(snapshot.days['2026-03-09']);
    expect(next.days['2026-03-10']).toEqual({ reviewed: 1, known: 0, learned: 1, xp: 2 });
    expect(next.settings).toEqual(snapshot.settings);
    expect(next.bestStreak).toBe(7); // рекорд не уменьшается
    expect(progress).toEqual(snapshot);
  });

  it('пересчитывает bestStreak по календарным дням и сохраняет рекорд после пропуска', () => {
    let progress = createDefaultProgress();
    progress = recordReview(progress, 'w', 'know', at(2026, 1, 30, 10)).progress;
    expect(progress.bestStreak).toBe(1);
    progress = recordReview(progress, 'w', 'know', at(2026, 1, 31, 10)).progress;
    expect(progress.bestStreak).toBe(2);
    progress = recordReview(progress, 'w', 'know', at(2026, 2, 1, 10)).progress;
    expect(progress.bestStreak).toBe(3);
    expect(Object.keys(progress.days).sort()).toEqual(['2026-01-30', '2026-01-31', '2026-02-01']);

    // Пропуск 2 февраля: серия начинается заново, рекорд остаётся 3.
    progress = recordReview(progress, 'w', 'know', at(2026, 2, 3, 10)).progress;
    expect(currentStreak(progress.days, at(2026, 2, 3, 10))).toBe(1);
    expect(progress.bestStreak).toBe(3);
    expect(progress.cards.w.phase).toBe('mastered');
    expect(progress.cards.w.reps).toBe(4);
    expect(progress.days['2026-02-03']).toEqual({ reviewed: 1, known: 1, learned: 0, xp: 25 });
  });
});

describe('stats: overallStats', () => {
  const now = at(2026, 3, 10, 12);

  it('считает reviewed/mastered/learning/fresh, точность, XP, серию и цель', () => {
    const cards: Record<string, CardState> = {
      a: cardVia('a', ['know', 'know', 'know', 'know']), // mastered
      b: cardVia('b', ['know', 'know']), // review
      c: cardVia('c', ['learn']), // learning, но изученная
      d: newCardState('d', now), // новая
    };
    const progress: ProgressData = {
      ...createDefaultProgress(),
      cards,
      days: {
        '2026-03-09': dayStat(2, 2, 0, 20),
        '2026-03-10': dayStat(2, 1, 1, 12),
      },
      bestStreak: 1,
      settings: { ...defaultSettings(), dailyGoal: 2 },
    };

    const stats: OverallStats = overallStats(progress, now, 10);
    expect(stats).toEqual({
      totalWords: 10,
      reviewed: 3,
      mastered: 1,
      learning: 2,
      fresh: 7,
      accuracy: 0.75,
      streak: 2,
      bestStreak: 2,
      xp: 32,
      todayReviewed: 2,
      dailyGoal: 2,
      goalReached: true,
    });
  });

  it('пустой прогресс: нулевые показатели и accuracy 0', () => {
    const stats = overallStats(createDefaultProgress(), now, 12);
    expect(stats).toEqual({
      totalWords: 12,
      reviewed: 0,
      mastered: 0,
      learning: 0,
      fresh: 12,
      accuracy: 0,
      streak: 0,
      bestStreak: 0,
      xp: 0,
      todayReviewed: 0,
      dailyGoal: 20,
      goalReached: false,
    });
  });

  it('goalReached сравнивает сегодняшние повторения с дневной целью', () => {
    const progress: ProgressData = {
      ...createDefaultProgress(),
      days: { '2026-03-10': dayStat(4, 2, 2, 24) },
    };
    expect(overallStats({ ...progress, settings: { ...defaultSettings(), dailyGoal: 5 } }, now, 10).goalReached).toBe(false);
    const exact = overallStats({ ...progress, settings: { ...defaultSettings(), dailyGoal: 4 } }, now, 10);
    expect(exact.goalReached).toBe(true);
    expect(exact.todayReviewed).toBe(4);
    expect(exact.accuracy).toBe(0.5);
  });

  it('fresh не уходит в минус, если словарь меньше числа изученных карточек', () => {
    const progress: ProgressData = {
      ...createDefaultProgress(),
      cards: {
        a: cardVia('a', ['know']),
        b: cardVia('b', ['know']),
        c: cardVia('c', ['learn']),
      },
    };
    const stats = overallStats(progress, now, 2);
    expect(stats.reviewed).toBe(3);
    expect(stats.fresh).toBe(0);
  });

  it('bestStreak — максимум из сохранённого рекорда и текущей серии', () => {
    const days = { '2026-03-09': dayStat(1), '2026-03-10': dayStat(1) };
    const withHighRecord = overallStats(
      { ...createDefaultProgress(), days, bestStreak: 10 },
      now,
      5,
    );
    expect(withHighRecord.streak).toBe(2);
    expect(withHighRecord.bestStreak).toBe(10);
    const withLowRecord = overallStats(
      { ...createDefaultProgress(), days, bestStreak: 0 },
      now,
      5,
    );
    expect(withLowRecord.bestStreak).toBe(2);
  });
});

describe('stats: activity', () => {
  const now = at(2026, 3, 2, 12); // понедельник

  it('возвращает 14 дней от старого к сегодняшнему с ключами, подписями и флагом isToday', () => {
    const days: Record<string, DayStat> = {
      '2026-02-17': dayStat(1, 1, 0, 10), // самый старый из 14 дней
      '2026-02-28': dayStat(4, 3, 1, 34),
      '2026-03-02': dayStat(3, 2, 1, 24),
    };
    const points = activity(days, now);

    expect(points).toHaveLength(14);
    expect(points[0]).toEqual({
      key: '2026-02-17',
      label: 'вт',
      reviewed: 1,
      known: 1,
      isToday: false,
    });
    expect(points[13]).toEqual({
      key: '2026-03-02',
      label: 'пн',
      reviewed: 3,
      known: 2,
      isToday: true,
    });
    expect(points[11]).toEqual({
      key: '2026-02-28',
      label: 'сб',
      reviewed: 4,
      known: 3,
      isToday: false,
    });
    expect(points[12]).toEqual({
      key: '2026-03-01',
      label: 'вс',
      reviewed: 0,
      known: 0,
      isToday: false,
    });

    // Каждая точка соответствует календарному дню и правильной подписи дня недели.
    for (let j = 0; j < points.length; j++) {
      const offset = 13 - j;
      const date = new Date(2026, 2, 2 - offset); // март = индекс месяца 2
      expect(points[j].key).toBe(dayKey(date.getTime()));
      expect(points[j].label).toBe(WEEKDAYS[date.getDay()]);
      expect(points[j].isToday).toBe(j === 13);
    }
    expect(points.filter((p) => p.isToday)).toHaveLength(1);
  });

  it('поддерживает произвольное n, включая 0 и 1', () => {
    const days: Record<string, DayStat> = { '2026-03-02': dayStat(2, 1, 1, 12) };
    const three = activity(days, now, 3);
    expect(three.map((p) => p.key)).toEqual(['2026-02-28', '2026-03-01', '2026-03-02']);
    expect(three.map((p) => p.label)).toEqual(['сб', 'вс', 'пн']);
    expect(three.map((p) => p.isToday)).toEqual([false, false, true]);
    expect(three[2].reviewed).toBe(2);

    expect(activity(days, now, 0)).toEqual([]);
    const one = activity(days, now, 1);
    expect(one).toHaveLength(1);
    expect(one[0]).toMatchObject({ key: '2026-03-02', isToday: true, reviewed: 2, known: 1 });
  });
});

describe('stats: topicBreakdown', () => {
  it('возвращает все 12 тем, у пустых тем нули', () => {
    const result = topicBreakdown([], {});
    expect(Object.keys(result)).toHaveLength(12);
    for (const topic of TOPICS) {
      expect(result[topic.id]).toEqual({ total: 0, mastered: 0, learning: 0, fresh: 0 });
    }
  });

  it('распределяет слова по темам на mastered / learning / fresh', () => {
    const words = [
      makeWord('b1', 'basics'),
      makeWord('b2', 'basics'),
      makeWord('b3', 'basics'),
      makeWord('b4', 'basics'),
      makeWord('f1', 'food'),
      makeWord('f2', 'food'),
      makeWord('t1', 'travel'),
    ];
    const cards: Record<string, CardState> = {
      b1: cardVia('b1', ['know', 'know', 'know', 'know']), // mastered
      b2: cardVia('b2', ['know']), // review → learning
      b3: cardVia('b3', ['learn']), // learning (изученная)
      b4: newCardState('b4', at(2026, 3, 1)), // новая, есть состояние
      f2: cardVia('f2', ['know', 'know']), // learning
      // f1 и t1 без состояния → fresh
    };
    const result = topicBreakdown(words, cards);

    expect(result.basics).toEqual({ total: 4, mastered: 1, learning: 2, fresh: 1 });
    expect(result.food).toEqual({ total: 2, mastered: 0, learning: 1, fresh: 1 });
    expect(result.travel).toEqual({ total: 1, mastered: 0, learning: 0, fresh: 1 });
    expect(result.people).toEqual({ total: 0, mastered: 0, learning: 0, fresh: 0 });

    for (const topic of TOPICS) {
      const t = result[topic.id];
      expect(t.total).toBe(t.mastered + t.learning + t.fresh);
    }
    const totalWords = Object.values(result).reduce((sum, t) => sum + t.total, 0);
    expect(totalWords).toBe(words.length);
  });
});
