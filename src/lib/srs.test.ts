import { describe, expect, it } from 'vitest';
import type { CardState, ReviewOutcome } from '../types';
import {
  DAY_MS,
  formatInterval,
  isDue,
  isNewCard,
  newCardState,
  schedule,
} from './srs';

const T = 1_700_000_000_000;

function makeCard(over: Partial<CardState> = {}): CardState {
  return {
    wordId: 'word',
    reps: 2,
    lapses: 1,
    interval: 3,
    ease: 2.5,
    dueAt: T,
    lastReviewedAt: T - 3 * DAY_MS,
    phase: 'review',
    ...over,
  };
}

/** Прогоняет цепочку «знаю» и возвращает все исходы + итоговое состояние. */
function knowChain(steps: number, start = T): { outcomes: ReviewOutcome[]; last: CardState } {
  let state: CardState | undefined;
  let now = start;
  const outcomes: ReviewOutcome[] = [];
  for (let i = 0; i < steps; i++) {
    const outcome = schedule(state, 'w', 'know', now);
    outcomes.push(outcome);
    state = outcome.state;
    now += outcome.state.interval * DAY_MS;
  }
  return { outcomes, last: state as CardState };
}

describe('srs: константы и новая карточка', () => {
  it('DAY_MS равен суткам в миллисекундах', () => {
    expect(DAY_MS).toBe(86_400_000);
  });

  it('newCardState создаёт новую карточку в фазе learning', () => {
    const card = newCardState('epiphany', T);
    expect(card).toEqual({
      wordId: 'epiphany',
      reps: 0,
      lapses: 0,
      interval: 0,
      ease: 2.5,
      dueAt: T,
      lastReviewedAt: null,
      phase: 'learning',
    });
  });
});

describe('srs: formatInterval', () => {
  it.each([
    [0, 'скоро'],
    [-3, 'скоро'],
    [1, '1 д'],
    [2, '2 д'],
    [7, '7 д'],
    [13, '13 д'],
    [14, '2 нед'],
    [18, '3 нед'],
    [21, '3 нед'],
    [28, '4 нед'],
    [59, '8 нед'],
    [60, '2 мес'],
    [90, '3 мес'],
    [365, '12 мес'],
  ])('formatInterval(%i) → «%s»', (days, expected) => {
    expect(formatInterval(days)).toBe(expected);
  });

  it('все подписи интервалов не длиннее 6 символов', () => {
    for (const days of [0, 1, 2, 9, 13, 14, 21, 35, 59, 60, 120, 268, 365]) {
      expect(formatInterval(days).length).toBeLessThanOrEqual(6);
    }
  });
});

describe('srs: schedule «знаю»', () => {
  it('новая карточка: reps 1, интервал 1 день, ease 2.55, фаза review, +10 XP', () => {
    const t = T;
    const out = schedule(undefined, 'serendipity', 'know', t);
    expect(out.state.wordId).toBe('serendipity');
    expect(out.state.reps).toBe(1);
    expect(out.state.lapses).toBe(0);
    expect(out.state.interval).toBe(1);
    expect(out.state.ease).toBeCloseTo(2.55, 10);
    expect(out.state.dueAt).toBe(t + DAY_MS);
    expect(out.state.lastReviewedAt).toBe(t);
    expect(out.state.phase).toBe('review');
    expect(out.xp).toBe(10);
    expect(out.becameMastered).toBe(false);
    expect(out.intervalLabel).toBe('1 д');
  });

  it('серия успехов: 1 → 3 → 7 → 19 (mastered, +25 XP) → 52 → 146 → 365 (потолок)', () => {
    const { outcomes } = knowChain(8, T);
    expect(outcomes.map((o) => o.state.interval)).toEqual([1, 3, 7, 19, 52, 146, 365, 365]);
    expect(outcomes.map((o) => o.state.phase)).toEqual([
      'review',
      'review',
      'review',
      'mastered',
      'mastered',
      'mastered',
      'mastered',
      'mastered',
    ]);
    expect(outcomes[0].state.ease).toBeCloseTo(2.55, 10);
    expect(outcomes[1].state.ease).toBeCloseTo(2.6, 10);
    expect(outcomes[2].state.ease).toBeCloseTo(2.65, 10);
    expect(outcomes[3].state.ease).toBeCloseTo(2.7, 10);
    expect(outcomes[4].state.ease).toBeCloseTo(2.75, 10);
    expect(outcomes[5].state.interval).toBe(146);
    expect(outcomes[5].state.ease).toBeLessThanOrEqual(2.8);
    expect(outcomes[6].state.ease).toBe(2.8);
    expect(outcomes[7].state.ease).toBe(2.8);
    expect(formatInterval(outcomes[3].state.interval)).toBe('3 нед');
    expect(formatInterval(outcomes[4].state.interval)).toBe('7 нед');
    expect(formatInterval(outcomes[5].state.interval)).toBe('5 мес');
    expect(formatInterval(outcomes[6].state.interval)).toBe('12 мес');
  });

  it('освоение засчитывается и даёт бонус только один раз', () => {
    const { outcomes } = knowChain(6, T);
    expect(outcomes.map((o) => o.becameMastered)).toEqual([false, false, false, true, false, false]);
    expect(outcomes.map((o) => o.xp)).toEqual([10, 10, 10, 25, 10, 10]);
  });

  it('reps 4 увеличивает интервал от предыдущего (или от 7, если interval = 0)', () => {
    const fromZero = schedule(makeCard({ reps: 3, interval: 0, phase: 'review', ease: 2.5 }), 'w', 'know', T);
    expect(fromZero.state.interval).toBe(Math.round(7 * 2.55)); // 18
    expect(fromZero.state.phase).toBe('mastered');
    expect(fromZero.becameMastered).toBe(true);

    const fromTen = schedule(makeCard({ reps: 4, interval: 10, phase: 'mastered', ease: 2.5 }), 'w', 'know', T);
    expect(fromTen.state.interval).toBe(Math.round(10 * 2.55)); // 26
    expect(fromTen.state.phase).toBe('mastered');
    expect(fromTen.becameMastered).toBe(false);
    expect(fromTen.xp).toBe(10);
  });

  it('ease не превышает 2.8', () => {
    const out = schedule(makeCard({ ease: 2.8, reps: 5, interval: 100, phase: 'mastered' }), 'w', 'know', T);
    expect(out.state.ease).toBe(2.8);
    expect(out.state.interval).toBe(280);
    const higher = schedule(makeCard({ ease: 2.79, reps: 5, interval: 100, phase: 'mastered' }), 'w', 'know', T);
    expect(higher.state.ease).toBe(2.8); // 2.79 + 0.05 = 2.84 → 2.8
  });

  it('dueAt отсчитывается от now, lapses и wordId сохраняются', () => {
    const now = T + 5 * DAY_MS + 1234;
    const base = makeCard({ reps: 1, interval: 1, lapses: 3, dueAt: T - 100 });
    const out = schedule(base, 'other-id', 'know', now);
    expect(out.state.dueAt).toBe(now + 3 * DAY_MS);
    expect(out.state.lastReviewedAt).toBe(now);
    expect(out.state.lapses).toBe(3);
    expect(out.state.wordId).toBe('word');
    expect(out.xp).toBe(10);
  });

  it('карточка в обучении после «знаю» становится review с reps 1', () => {
    const learning = makeCard({ reps: 0, interval: 0, phase: 'learning', ease: 2.3 });
    const out = schedule(learning, 'word', 'know', T);
    expect(out.state.reps).toBe(1);
    expect(out.state.interval).toBe(1);
    expect(out.state.phase).toBe('review');
    expect(out.state.ease).toBeCloseTo(2.35, 10);
    expect(out.state.dueAt).toBe(T + DAY_MS);
  });
});

describe('srs: schedule «повторю»', () => {
  it('новая карточка: сброс в learning, lapses 1, ease 2.3, +2 XP', () => {
    const out = schedule(undefined, 'w', 'learn', T);
    expect(out.state).toEqual({
      wordId: 'w',
      reps: 0,
      lapses: 1,
      interval: 0,
      ease: Math.max(1.3, 2.5 - 0.2),
      dueAt: T,
      lastReviewedAt: T,
      phase: 'learning',
    });
    expect(out.xp).toBe(2);
    expect(out.becameMastered).toBe(false);
    expect(out.intervalLabel).toBe('скоро');
  });

  it('освоенная карточка понижается до learning', () => {
    const mastered = makeCard({ reps: 6, lapses: 2, interval: 146, ease: 2.7, phase: 'mastered' });
    const out = schedule(mastered, 'word', 'learn', T);
    expect(out.state.phase).toBe('learning');
    expect(out.state.reps).toBe(0);
    expect(out.state.lapses).toBe(3);
    expect(out.state.interval).toBe(0);
    expect(out.state.ease).toBeCloseTo(2.5, 10);
    expect(out.state.dueAt).toBe(T);
    expect(out.state.lastReviewedAt).toBe(T);
    expect(out.becameMastered).toBe(false);
    expect(out.xp).toBe(2);
    expect(out.intervalLabel).toBe('скоро');
  });

  it('ease не опускается ниже 1.3', () => {
    const out = schedule(makeCard({ ease: 1.4 }), 'w', 'learn', T);
    expect(out.state.ease).toBe(1.3);
    const floored = schedule(makeCard({ ease: 1.3 }), 'w', 'learn', T);
    expect(floored.state.ease).toBe(1.3);
    const atMin = schedule(makeCard({ ease: 1.5 }), 'w', 'learn', T);
    expect(atMin.state.ease).toBeCloseTo(1.3, 10);
  });

  it('после «повторю» следующее «знаю» снова начинает с интервала 1 день', () => {
    const first = schedule(undefined, 'w', 'learn', T);
    const second = schedule(first.state, 'w', 'know', T + 60_000);
    expect(second.state.reps).toBe(1);
    expect(second.state.interval).toBe(1);
    expect(second.state.phase).toBe('review');
    expect(second.state.dueAt).toBe(T + 60_000 + DAY_MS);
    expect(second.becameMastered).toBe(false);
  });
});

describe('srs: чистота и предикаты', () => {
  it('schedule не мутирует входное состояние (замороженный объект)', () => {
    const base = Object.freeze(makeCard({ ease: 2.5 }));
    const snapshot = { ...base };
    const know = schedule(base, 'word', 'know', T);
    const learn = schedule(base, 'word', 'learn', T);
    expect(base).toEqual(snapshot);
    expect(know.state).not.toBe(base);
    expect(learn.state).not.toBe(base);
    expect(base.phase).toBe('review');
    expect(base.reps).toBe(2);
    expect(base.lastReviewedAt).toBe(T - 3 * DAY_MS);
  });

  it('isDue: только изученные карточки с dueAt <= now', () => {
    expect(isDue(undefined, T)).toBe(false);
    expect(isDue(newCardState('w', T - 10 * DAY_MS), T)).toBe(false);
    expect(isDue(makeCard({ lastReviewedAt: null, dueAt: T - 1000 }), T)).toBe(false);
    expect(isDue(makeCard({ dueAt: T - 1 }), T)).toBe(true);
    expect(isDue(makeCard({ dueAt: T }), T)).toBe(true);
    expect(isDue(makeCard({ dueAt: T + 1 }), T)).toBe(false);
  });

  it('isNewCard: нет состояния или lastReviewedAt === null', () => {
    expect(isNewCard(undefined)).toBe(true);
    expect(isNewCard(newCardState('w', T))).toBe(true);
    expect(isNewCard(makeCard({ lastReviewedAt: T, reps: 0, phase: 'learning' }))).toBe(false);
    expect(isNewCard(makeCard({ lastReviewedAt: T - DAY_MS, phase: 'mastered' }))).toBe(false);
  });
});
