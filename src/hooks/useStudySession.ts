import { useCallback, useRef, useState } from 'react';
import type {
  Direction,
  ProgressData,
  SessionFormat,
  SessionConfig,
  SessionItem,
  SessionResult,
  SwipeDir,
  Word,
} from '../types';
import { getWord } from '../data';
import { buildQueue, reinsertLearn } from '../lib/deck';
import { recordReview } from '../lib/stats';

export interface ActiveSession {
  config: SessionConfig;
  direction: Direction;
  /** Формат упражнений подхода: карточки, тест, печать, аудирование или микс. */
  format: SessionFormat;
  /** Оставшиеся word id; первый — верхняя карточка. */
  queue: string[];
  results: SessionItem[];
  total: number;
  startedAt: number;
  undo: UndoEntry[];
  /** Пул слов (выбранные темы) — нужен для следующего подхода после итогов. */
  pool: Word[];
}

export interface UndoEntry {
  prevProgress: ProgressData;
  wordId: string;
  reinserted: boolean;
}

export interface SummaryState {
  result: SessionResult;
  config: SessionConfig;
  direction: Direction;
  pool: Word[];
}

export interface ProgressAccess {
  get: () => ProgressData;
  set: (next: ProgressData) => void;
}

function scrollTop() {
  try {
    window.scrollTo(0, 0);
  } catch {
    /* SSR/тесты без window */
  }
}

export function useStudySession(access: ProgressAccess) {
  const [session, setSession] = useState<ActiveSession | null>(null);
  const [summary, setSummary] = useState<SummaryState | null>(null);
  const accessRef = useRef(access);
  accessRef.current = access;
  const sessionRef = useRef(session);
  sessionRef.current = session;

  const begin = useCallback((ids: string[], config: SessionConfig, direction: Direction, pool: Word[]) => {
    const next: ActiveSession = {
      config,
      direction,
      format: config.format ?? 'cards',
      queue: ids,
      results: [],
      total: ids.length,
      startedAt: Date.now(),
      undo: [],
      pool,
    };
    sessionRef.current = next;
    setSummary(null);
    setSession(next);
    // Подход начинается с верха экрана, даже если кнопку «Начать» нажали после прокрутки хаба.
    scrollTop();
  }, []);

  /**
   * Запускает подход по уже загруженному пулу слов (выбранные темы).
   * Фильтр по уровню применяется внутри buildQueue; тема в конфиге всегда 'all',
   * потому что пул уже ограничен выбранными темами.
   */
  const start = useCallback(
    (config: SessionConfig, direction: Direction, pool: Word[]): boolean => {
      const queue = buildQueue(pool, accessRef.current.get().cards, { ...config, topic: 'all' }, Date.now());
      if (queue.length === 0) return false;
      begin(
        queue.map((w) => w.id),
        config,
        direction,
        pool,
      );
      return true;
    },
    [begin],
  );

  /** Запуск подхода по произвольному списку id (быстрые колоды: слабые, избранное, к повторению). */
  const startIds = useCallback(
    (ids: string[], config: SessionConfig, direction: Direction, pool: Word[]): boolean => {
      const unique = [...new Set(ids)].filter((id) => getWord(id)).slice(0, 100);
      if (unique.length === 0) return false;
      begin(unique, { ...config, size: unique.length }, direction, pool);
      return true;
    },
    [begin],
  );

  const swipe = useCallback((dir: SwipeDir, expectedWordId?: string) => {
    const s = sessionRef.current;
    if (!s || s.queue.length === 0) return;
    const wordId = s.queue[0];
    // Запоздавший колбэк улетевшей карточки не должен записывать чужое слово.
    if (expectedWordId && expectedWordId !== wordId) return;
    const now = Date.now();
    const prevProgress = accessRef.current.get();
    const { progress: nextProgress, outcome } = recordReview(prevProgress, wordId, dir, now);
    accessRef.current.set(nextProgress);

    const rest = s.queue.slice(1);
    const queue = dir === 'learn' ? reinsertLearn(rest, wordId) : rest;
    const item: SessionItem = {
      wordId,
      dir,
      at: now,
      intervalLabel: outcome.intervalLabel,
      becameMastered: outcome.becameMastered,
      xp: outcome.xp,
    };
    const results = [...s.results, item];
    const undo = [...s.undo, { prevProgress, wordId, reinserted: dir === 'learn' }].slice(-30);

    if (queue.length === 0) {
      const result: SessionResult = {
        items: results,
        startedAt: s.startedAt,
        finishedAt: now,
        xp: results.reduce((sum, it) => sum + it.xp, 0),
      };
      // Первый урок завершён — подсказки на карточке больше не показываем.
      const finishedProgress = accessRef.current.get();
      if (!finishedProgress.settings.firstLessonDone) {
        accessRef.current.set({
          ...finishedProgress,
          settings: { ...finishedProgress.settings, firstLessonDone: true },
        });
      }
      setSession(null);
      sessionRef.current = null;
      setSummary({ result, config: s.config, direction: s.direction, pool: s.pool });
      scrollTop();
    } else {
      const next: ActiveSession = { ...s, queue, results, undo };
      sessionRef.current = next;
      setSession(next);
    }
  }, []);

  const undo = useCallback(() => {
    const s = sessionRef.current;
    if (!s || s.undo.length === 0) return;
    const last = s.undo[s.undo.length - 1];
    // Откатываем только прогресс: настройки, изменённые после свайпа, сохраняем.
    accessRef.current.set({ ...last.prevProgress, settings: accessRef.current.get().settings });
    let queue = s.queue.slice();
    if (last.reinserted) {
      const idx = queue.lastIndexOf(last.wordId);
      if (idx >= 0) queue.splice(idx, 1);
    }
    queue = [last.wordId, ...queue];
    const next: ActiveSession = {
      ...s,
      queue,
      results: s.results.slice(0, -1),
      undo: s.undo.slice(0, -1),
    };
    sessionRef.current = next;
    setSession(next);
  }, []);

  const exit = useCallback(() => {
    const s = sessionRef.current;
    // Если из первого урока вышли, успев сделать хотя бы один свайп, он тоже считается пройденным.
    if (s && s.results.length > 0) {
      const cur = accessRef.current.get();
      if (!cur.settings.firstLessonDone) {
        accessRef.current.set({
          ...cur,
          settings: { ...cur.settings, firstLessonDone: true },
        });
      }
    }
    sessionRef.current = null;
    setSession(null);
    scrollTop();
  }, []);

  const dismissSummary = useCallback(() => setSummary(null), []);

  const retryHard = useCallback((): boolean => {
    const sum = summary;
    if (!sum) return false;
    // Именно те слова, которые хотя бы раз свайпнули влево, в порядке появления.
    const ids: string[] = [];
    for (const it of sum.result.items) {
      if (it.dir === 'learn' && !ids.includes(it.wordId)) ids.push(it.wordId);
    }
    if (ids.length === 0) return false;
    const capped = ids.slice(0, 100);
    begin(capped, { ...sum.config, mode: 'smart', size: capped.length }, sum.direction, sum.pool);
    return true;
  }, [begin, summary]);

  /** «Ещё подход» с экрана итогов: тот же набор, а если он исчерпан — умный режим. */
  const again = useCallback((): boolean => {
    const sum = summary;
    if (!sum) return false;
    if (start(sum.config, sum.direction, sum.pool)) return true;
    return start({ ...sum.config, mode: 'smart' }, sum.direction, sum.pool);
  }, [summary, start]);

  /** Слово для верхней карточки (или null). */
  const currentWord = session ? getWord(session.queue[0]) ?? null : null;

  return { session, summary, currentWord, start, startIds, swipe, undo, exit, dismissSummary, retryHard, again };
}
