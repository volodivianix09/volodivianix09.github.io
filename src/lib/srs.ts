/**
 * Интервальное повторение (облегчённый SM-2).
 *
 * Правила:
 *  - «знаю»: серия успехов растёт, ease +0.05 (1.3–2.8), интервалы 1 → 3 → 7 → round(пред. × ease);
 *    на 4-м успехе подряд карточка становится освоенной (phase = 'mastered').
 *  - «повторю»: сброс в обучение, reps = 0, ease −0.2 (не ниже 1.3), карточка снова доступна сразу.
 *
 * Все функции чистые: входное состояние карточки никогда не мутируется.
 */
import type { CardState, ReviewOutcome, SwipeDir } from '../types';

/** Длительность одних суток в миллисекундах. */
export const DAY_MS = 86_400_000;

const EASE_MIN = 1.3;
const EASE_MAX = 2.8;
const EASE_START = 2.5;
const EASE_KNOWN_STEP = 0.05;
const EASE_LEARN_STEP = 0.2;
const INTERVAL_CAP_DAYS = 365;
const MASTERED_REPS = 4;
const XP_KNOWN = 10;
const XP_MASTERED_BONUS = 15;
const XP_LEARN = 2;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Новая карточка: ещё не изучалась, доступна прямо сейчас. */
export function newCardState(wordId: string, now: number): CardState {
  return {
    wordId,
    reps: 0,
    lapses: 0,
    interval: 0,
    ease: EASE_START,
    dueAt: now,
    lastReviewedAt: null,
    phase: 'learning',
  };
}

/**
 * Человекочитаемая подпись интервала (не длиннее 6 символов):
 * 0 → «скоро», 1 → «1 д», 2–13 → «N д», 14–59 → «N нед», ≥60 → «N мес».
 */
export function formatInterval(days: number): string {
  if (!Number.isFinite(days) || days <= 0) return 'скоро';
  const rounded = Math.round(days);
  if (rounded <= 1) return '1 д';
  if (days < 14) return `${rounded} д`;
  if (days < 60) return `${Math.round(days / 7)} нед`;
  return `${Math.round(days / 30)} мес`;
}

/**
 * Применяет результат свайпа к карточке и возвращает новое состояние,
 * начисленный XP, флаг первого освоения и подпись интервала.
 */
export function schedule(
  state: CardState | undefined,
  wordId: string,
  dir: SwipeDir,
  now: number,
): ReviewOutcome {
  const base = state ?? newCardState(wordId, now);

  if (dir === 'know') {
    const reps = base.reps + 1;
    const ease = clamp(base.ease + EASE_KNOWN_STEP, EASE_MIN, EASE_MAX);

    let interval: number;
    if (reps === 1) {
      interval = 1;
    } else if (reps === 2) {
      interval = 3;
    } else if (reps === 3) {
      interval = 7;
    } else {
      const prev = base.interval > 0 ? base.interval : 7;
      interval = Math.min(INTERVAL_CAP_DAYS, Math.max(1, Math.round(prev * ease)));
    }

    const phase: CardState['phase'] = reps >= MASTERED_REPS ? 'mastered' : 'review';
    const becameMastered = phase === 'mastered' && base.phase !== 'mastered';
    const xp = XP_KNOWN + (becameMastered ? XP_MASTERED_BONUS : 0);

    return {
      state: {
        wordId: base.wordId || wordId,
        reps,
        lapses: base.lapses,
        interval,
        ease,
        dueAt: now + interval * DAY_MS,
        lastReviewedAt: now,
        phase,
      },
      xp,
      becameMastered,
      intervalLabel: formatInterval(interval),
    };
  }

  // dir === 'learn' — «повторю»: возвращаем карточку в обучение.
  const ease = clamp(base.ease - EASE_LEARN_STEP, EASE_MIN, EASE_MAX);
  return {
    state: {
      wordId: base.wordId || wordId,
      reps: 0,
      lapses: base.lapses + 1,
      interval: 0,
      ease,
      dueAt: now,
      lastReviewedAt: now,
      phase: 'learning',
    },
    xp: XP_LEARN,
    becameMastered: false,
    intervalLabel: 'скоро',
  };
}

/** Просрочена ли карточка: только для уже изученных (lastReviewedAt !== null). */
export function isDue(state: CardState | undefined, now: number): boolean {
  return state !== undefined && state.lastReviewedAt !== null && state.dueAt <= now;
}

/** Новая ли карточка: состояния нет или она ещё ни разу не повторялась. */
export function isNewCard(state: CardState | undefined): boolean {
  return state === undefined || state.lastReviewedAt === null;
}
