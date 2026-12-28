/**
 * Сборка очереди слов для подхода и вспомогательные операции над ней.
 * Все функции чистые: входные массивы и объекты не мутируются.
 */
import type { CardState, SessionConfig, Word } from '../types';

const MIN_SESSION_SIZE = 1;
const MAX_SESSION_SIZE = 100;
const LEARN_REINSERT_GAP = 3;

/** Перемешивание Фишера–Йетса. Возвращает новый массив, исходный не меняется. */
export function shuffle<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const result = items.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const r = rng();
    const raw = Number.isFinite(r) ? Math.floor(r * (i + 1)) : 0;
    const j = Math.min(i, Math.max(0, raw));
    if (j !== i) {
      const tmp = result[i];
      result[i] = result[j];
      result[j] = tmp;
    }
  }
  return result;
}

interface DueEntry {
  word: Word;
  dueAt: number;
}

function compareDue(a: DueEntry, b: DueEntry): number {
  if (a.dueAt !== b.dueAt) return a.dueAt - b.dueAt;
  if (a.word.id < b.word.id) return -1;
  if (a.word.id > b.word.id) return 1;
  return 0;
}

function normalizeSize(size: number): number {
  const floored = Number.isFinite(size) ? Math.floor(size) : MIN_SESSION_SIZE;
  return Math.min(MAX_SESSION_SIZE, Math.max(MIN_SESSION_SIZE, floored));
}

/**
 * Собирает очередь слов подхода.
 *  - smart: просроченные (по dueAt, затем по id) → новые (перемешаны) → ближайшие будущие;
 *  - new: только новые (перемешаны);
 *  - review: только изученные — просроченные, затем ближайшие будущие; без новых.
 */
export function buildQueue(
  words: readonly Word[],
  cards: Record<string, CardState>,
  cfg: SessionConfig,
  now: number,
  rng: () => number = Math.random,
): Word[] {
  const size = normalizeSize(cfg.size);

  const fresh: Word[] = [];
  const due: DueEntry[] = [];
  const upcoming: DueEntry[] = [];

  for (const word of words) {
    if (cfg.topic !== 'all' && word.topic !== cfg.topic) continue;
    if (cfg.level !== 'all' && word.level !== cfg.level) continue;

    const state = cards[word.id];
    if (!state || state.lastReviewedAt === null) {
      fresh.push(word);
    } else if (state.dueAt <= now) {
      due.push({ word, dueAt: state.dueAt });
    } else {
      upcoming.push({ word, dueAt: state.dueAt });
    }
  }

  const take = (picked: readonly Word[]): Word[] => picked.slice(0, size);
  const freshShuffled = (): Word[] => shuffle(fresh, rng);

  if (cfg.mode === 'new') {
    return take(freshShuffled());
  }

  due.sort(compareDue);
  upcoming.sort(compareDue);
  const dueWords = due.map((entry) => entry.word);
  const upcomingWords = upcoming.map((entry) => entry.word);

  if (cfg.mode === 'review') {
    return take([...dueWords, ...upcomingWords]);
  }

  // cfg.mode === 'smart'
  return take([...dueWords, ...freshShuffled(), ...upcomingWords]);
}

/**
 * Возвращает НОВУЮ очередь, в которой wordId будет показано не раньше чем через
 * три другие карточки: вставка на позицию Math.min(3, queue.length).
 */
export function reinsertLearn(queue: readonly string[], wordId: string): string[] {
  const next = queue.slice();
  next.splice(Math.min(LEARN_REINSERT_GAP, next.length), 0, wordId);
  return next;
}

export interface WordCounts {
  total: number;
  due: number;
  fresh: number;
  upcoming: number;
  mastered: number;
}

/** Счётчики по всему словарю: всего, к повторению, новые, будущие, освоенные. */
export function countsFor(
  words: readonly Word[],
  cards: Record<string, CardState>,
  now: number,
): WordCounts {
  let due = 0;
  let fresh = 0;
  let upcoming = 0;
  let mastered = 0;

  for (const word of words) {
    const state = cards[word.id];
    if (!state || state.lastReviewedAt === null) {
      fresh++;
    } else if (state.dueAt <= now) {
      due++;
    } else {
      upcoming++;
    }
    if (state && state.phase === 'mastered') mastered++;
  }

  return { total: words.length, due, fresh, upcoming, mastered };
}
