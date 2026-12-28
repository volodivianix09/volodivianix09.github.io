import { describe, expect, it } from 'vitest';
import type { CardState, Level, SessionConfig, TopicId, Word } from '../types';
import {
  buildQueue,
  countsFor,
  reinsertLearn,
  shuffle,
  type WordCounts,
} from './deck';
import { DAY_MS, newCardState } from './srs';

const NOW = 1_700_000_000_000;

function makeWord(id: string, topic: TopicId = 'basics', level: Level = 'A1'): Word {
  return {
    id,
    en: id,
    ru: `ru-${id}`,
    pos: 'noun',
    level,
    topic,
    ipa: '',
    exampleEn: 'Example sentence.',
    exampleRu: 'Пример.',
  };
}

function reviewedCard(id: string, dueAt: number, over: Partial<CardState> = {}): CardState {
  return {
    wordId: id,
    reps: 1,
    lapses: 0,
    interval: 1,
    ease: 2.55,
    dueAt,
    lastReviewedAt: NOW - DAY_MS,
    phase: 'review',
    ...over,
  };
}

function makeCfg(over: Partial<SessionConfig> = {}): SessionConfig {
  return { topic: 'all', level: 'all', size: 10, mode: 'smart', ...over };
}

/** Детерминированный ГПСЧ (LCG) для проверки воспроизводимости перемешивания. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const ids = (words: readonly Word[]): string[] => words.map((w) => w.id);

describe('deck: shuffle', () => {
  it('возвращает перестановку и не мутирует исходный массив', () => {
    const source = ['a', 'b', 'c', 'd', 'e', 'f'];
    const frozen = Object.freeze([...source]);
    const result = shuffle(frozen, seeded(7));
    expect(result).not.toBe(frozen);
    expect([...result].sort()).toEqual([...source].sort());
    expect(frozen).toEqual(source);
  });

  it('детерминирован при одинаковом rng и зависит от seed', () => {
    const source = Array.from({ length: 12 }, (_, i) => i);
    expect(shuffle(source, seeded(42))).toEqual(shuffle(source, seeded(42)));
    expect(shuffle(source, seeded(42))).not.toEqual(shuffle(source, seeded(43)));
  });

  it('граничные значения rng: 0.999 не меняет порядок, 0 даёт известный сдвиг', () => {
    expect(shuffle([1, 2, 3, 4], () => 0.999)).toEqual([1, 2, 3, 4]);
    expect(shuffle([1, 2, 3, 4], () => 0)).toEqual([2, 3, 4, 1]);
  });

  it('пустой и одноэлементный массивы', () => {
    expect(shuffle([], seeded(1))).toEqual([]);
    expect(shuffle(['only'], seeded(1))).toEqual(['only']);
  });
});

describe('deck: buildQueue — фильтры и режимы', () => {
  const words: Word[] = [
    makeWord('a', 'food', 'A1'),
    makeWord('b', 'food', 'A2'),
    makeWord('c', 'travel', 'A1'),
    makeWord('d', 'travel', 'A2'),
    makeWord('e', 'food', 'A1'),
  ];

  it('фильтрует по теме', () => {
    const queue = buildQueue(words, {}, makeCfg({ topic: 'food' }), NOW, seeded(1));
    expect(queue).toHaveLength(3);
    expect(queue.every((w) => w.topic === 'food')).toBe(true);
  });

  it('фильтрует по уровню', () => {
    const queue = buildQueue(words, {}, makeCfg({ level: 'A2' }), NOW, seeded(1));
    expect([...ids(queue)].sort()).toEqual(['b', 'd']);
  });

  it('фильтрует по теме и уровню одновременно', () => {
    const queue = buildQueue(words, {}, makeCfg({ topic: 'food', level: 'A1' }), NOW, seeded(1));
    expect([...ids(queue)].sort()).toEqual(['a', 'e']);
    expect(buildQueue(words, {}, makeCfg({ topic: 'tech' }), NOW, seeded(1))).toEqual([]);
  });

  it('smart: порядок due (по dueAt, затем id) → fresh → upcoming (по dueAt)', () => {
    const all = [
      makeWord('fresh1'),
      makeWord('up1'),
      makeWord('due-late'),
      makeWord('up2'),
      makeWord('due-tie-b'),
      makeWord('due-tie-a'),
      makeWord('due-early'),
      makeWord('fresh2'),
    ];
    const cards: Record<string, CardState> = {
      up1: reviewedCard('up1', NOW + 5 * DAY_MS),
      'due-late': reviewedCard('due-late', NOW - 1 * DAY_MS),
      up2: reviewedCard('up2', NOW + 1 * DAY_MS),
      'due-tie-b': reviewedCard('due-tie-b', NOW - 3 * DAY_MS),
      'due-tie-a': reviewedCard('due-tie-a', NOW - 3 * DAY_MS),
      'due-early': reviewedCard('due-early', NOW - 10 * DAY_MS),
      // fresh1 и fresh2 без состояния
    };
    const queue = buildQueue(all, cards, makeCfg({ size: 20 }), NOW, seeded(5));
    expect(ids(queue).slice(0, 4)).toEqual(['due-early', 'due-tie-a', 'due-tie-b', 'due-late']);
    // затем идут fresh1/fresh2 в перемешанном порядке
    expect([...ids(queue).slice(4, 6)].sort()).toEqual(['fresh1', 'fresh2']);
    expect(ids(queue).slice(6)).toEqual(['up2', 'up1']);
  });

  it('smart: fresh перемешивается детерминированно при данном rng', () => {
    const freshWords = ['f1', 'f2', 'f3', 'f4', 'f5'].map((id) => makeWord(id));
    const q1 = ids(buildQueue(freshWords, {}, makeCfg({ size: 3 }), NOW, seeded(123)));
    const q2 = ids(buildQueue(freshWords, {}, makeCfg({ size: 3 }), NOW, seeded(123)));
    const qAll = ids(buildQueue(freshWords, {}, makeCfg({ size: 5 }), NOW, seeded(123)));
    expect(q1).toEqual(q2);
    expect(q1).toEqual(shuffle(ids(freshWords), seeded(123)).slice(0, 3));
    expect([...qAll].sort()).toEqual(['f1', 'f2', 'f3', 'f4', 'f5']);
  });

  it('smart: добивает подход ближайшими будущими до size', () => {
    const due = [makeWord('d1'), makeWord('d2')];
    const fresh = [makeWord('f1')];
    const upcoming = [makeWord('u1'), makeWord('u2'), makeWord('u3')];
    const all = [...upcoming, ...fresh, ...due];
    const cards: Record<string, CardState> = {
      d1: reviewedCard('d1', NOW - 2 * DAY_MS),
      d2: reviewedCard('d2', NOW - 1 * DAY_MS),
      u1: reviewedCard('u1', NOW + 10 * DAY_MS),
      u2: reviewedCard('u2', NOW + 1 * DAY_MS),
      u3: reviewedCard('u3', NOW + 5 * DAY_MS),
    };
    const queue = buildQueue(all, cards, makeCfg({ size: 5 }), NOW, seeded(1));
    expect(ids(queue)).toEqual(['d1', 'd2', 'f1', 'u2', 'u3']);
  });

  it('new: только новые карточки, перемешанные, не больше size', () => {
    const all = ['n1', 'n2', 'n3', 'n4', 'r-due', 'r-up'].map((id) => makeWord(id));
    const cards: Record<string, CardState> = {
      'r-due': reviewedCard('r-due', NOW - DAY_MS),
      'r-up': reviewedCard('r-up', NOW + DAY_MS),
    };
    const queue = buildQueue(all, cards, makeCfg({ mode: 'new', size: 3 }), NOW, seeded(99));
    expect(queue).toHaveLength(3);
    expect(queue.every((w) => w.id.startsWith('n'))).toBe(true);
    expect(queue.map((w) => w.id)).toEqual(
      shuffle(['n1', 'n2', 'n3', 'n4'], seeded(99)).slice(0, 3),
    );
    // Если новых меньше size — возвращаются только они.
    const small = buildQueue(all, cards, makeCfg({ mode: 'new', size: 50 }), NOW, seeded(99));
    expect([...ids(small)].sort()).toEqual(['n1', 'n2', 'n3', 'n4']);
  });

  it('review: исключает новые, сначала просроченные, затем ближайшие будущие', () => {
    const all = ['n1', 'f-due', 'f-up2', 'f-due2', 'f-up1'].map((id) => makeWord(id));
    const cards: Record<string, CardState> = {
      'f-due': reviewedCard('f-due', NOW - 2 * DAY_MS),
      'f-due2': reviewedCard('f-due2', NOW - 5 * DAY_MS),
      'f-up1': reviewedCard('f-up1', NOW + 1 * DAY_MS),
      'f-up2': reviewedCard('f-up2', NOW + 3 * DAY_MS),
    };
    const queue = buildQueue(all, cards, makeCfg({ mode: 'review', size: 10 }), NOW, seeded(3));
    expect(ids(queue)).toEqual(['f-due2', 'f-due', 'f-up1', 'f-up2']);
    const limited = buildQueue(all, cards, makeCfg({ mode: 'review', size: 3 }), NOW, seeded(3));
    expect(ids(limited)).toEqual(['f-due2', 'f-due', 'f-up1']);
    const noReviewed = buildQueue(all, {}, makeCfg({ mode: 'review', size: 10 }), NOW, seeded(3));
    expect(noReviewed).toEqual([]);
  });

  it('review: возвращает только изученные карточки, даже если новых больше', () => {
    const freshWords = ['n1', 'n2', 'n3', 'n4', 'n5'].map((id) => makeWord(id));
    const cards: Record<string, CardState> = {
      'r-up': reviewedCard('r-up', NOW + 2 * DAY_MS),
    };
    const queue = buildQueue(
      [...freshWords, makeWord('r-up')],
      cards,
      makeCfg({ mode: 'review', size: 10 }),
      NOW,
      seeded(1),
    );
    expect(ids(queue)).toEqual(['r-up']);
  });

  it('smart: пустой список и отсутствие подходящих слов дают []', () => {
    expect(buildQueue([], {}, makeCfg(), NOW)).toEqual([]);
    const onlyReviewed = [makeWord('r')];
    const cards = { r: reviewedCard('r', NOW + 1000) };
    expect(buildQueue(onlyReviewed, cards, makeCfg({ topic: 'tech' }), NOW)).toEqual([]);
  });

  it('size: дробное и нулевое/отрицательное значение нормализуются к 1..100', () => {
    const freshWords = Array.from({ length: 120 }, (_, i) => makeWord(`w${String(i).padStart(3, '0')}`));
    expect(buildQueue(freshWords, {}, makeCfg({ size: 3.9 }), NOW, seeded(1))).toHaveLength(3);
    expect(buildQueue(freshWords, {}, makeCfg({ size: 0 }), NOW, seeded(1))).toHaveLength(1);
    expect(buildQueue(freshWords, {}, makeCfg({ size: -50 }), NOW, seeded(1))).toHaveLength(1);
    expect(buildQueue(freshWords, {}, makeCfg({ size: 1000 }), NOW, seeded(1))).toHaveLength(100);
    expect(buildQueue(freshWords, {}, makeCfg({ size: 2.1 }), NOW, seeded(1))).toHaveLength(2);
  });

  it('новая карточка с lastReviewedAt = null считается новой, даже если dueAt в прошлом', () => {
    const w = makeWord('n');
    const cards = { n: newCardState('n', NOW - 5 * DAY_MS) };
    expect(ids(buildQueue([w], cards, makeCfg({ mode: 'new' }), NOW, seeded(1)))).toEqual(['n']);
    expect(buildQueue([w], cards, makeCfg({ mode: 'review' }), NOW, seeded(1))).toEqual([]);
  });

  it('карточка с dueAt ровно now попадает в просроченные', () => {
    const w = makeWord('d');
    const cards = { d: reviewedCard('d', NOW) };
    expect(ids(buildQueue([w], cards, makeCfg({ mode: 'review' }), NOW, seeded(1)))).toEqual(['d']);
  });
});

describe('deck: reinsertLearn', () => {
  it('вставляет слово не раньше чем через 3 другие карточки', () => {
    expect(reinsertLearn([], 'x')).toEqual(['x']);
    expect(reinsertLearn(['a'], 'x')).toEqual(['a', 'x']);
    expect(reinsertLearn(['a', 'b'], 'x')).toEqual(['a', 'b', 'x']);
    expect(reinsertLearn(['a', 'b', 'c'], 'x')).toEqual(['a', 'b', 'c', 'x']);
    expect(reinsertLearn(['a', 'b', 'c', 'd'], 'x')).toEqual(['a', 'b', 'c', 'x', 'd']);
    expect(reinsertLearn(['a', 'b', 'c', 'd', 'e', 'f'], 'x')).toEqual(['a', 'b', 'c', 'x', 'd', 'e', 'f']);
  });

  it('не мутирует исходную очередь и возвращает новый массив', () => {
    const queue = Object.freeze(['a', 'b', 'c', 'd']);
    const next = reinsertLearn(queue, 'x');
    expect(queue).toEqual(['a', 'b', 'c', 'd']);
    expect(next).not.toBe(queue);
    expect(next).toEqual(['a', 'b', 'c', 'x', 'd']);
  });
});

describe('deck: countsFor', () => {
  it('считает total, fresh, due, upcoming и mastered по всем словам', () => {
    const all = ['new', 'due', 'up', 'mastered-due', 'mastered-up'].map((id) => makeWord(id));
    const cards: Record<string, CardState> = {
      due: reviewedCard('due', NOW - 1000),
      up: reviewedCard('up', NOW + 1000),
      'mastered-due': reviewedCard('mastered-due', NOW - 1000, { phase: 'mastered', reps: 4 }),
      'mastered-up': reviewedCard('mastered-up', NOW + 5 * DAY_MS, { phase: 'mastered', reps: 4 }),
    };
    const counts: WordCounts = countsFor(all, cards, NOW);
    expect(counts).toEqual({ total: 5, due: 2, fresh: 1, upcoming: 2, mastered: 2 });
  });

  it('карточка без состояния — новая; пустой словарь даёт нули', () => {
    const single = makeWord('only');
    expect(countsFor([single], {}, NOW)).toEqual({
      total: 1,
      due: 0,
      fresh: 1,
      upcoming: 0,
      mastered: 0,
    });
    expect(countsFor([], {}, NOW)).toEqual({ total: 0, due: 0, fresh: 0, upcoming: 0, mastered: 0 });
  });

  it('dueAt === now считается просроченным', () => {
    const w = makeWord('w');
    const counts = countsFor([w], { w: reviewedCard('w', NOW) }, NOW);
    expect(counts.due).toBe(1);
    expect(counts.upcoming).toBe(0);
  });
});
