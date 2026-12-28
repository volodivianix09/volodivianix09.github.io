import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { TopicId, Word } from '../types';
import {
  getLoadedWords,
  getWordsVersion,
  loadTopics,
  normalizeTopics,
  subscribeWords,
} from '../data';

/**
 * Возвращает слова выбранных тем (пустой массив тем = все темы).
 * Нужные чанки подгружаются лениво; пока данных нет — words === null.
 */
export function useWords(topics: readonly TopicId[]): { words: Word[] | null; loading: boolean } {
  const normalized = useMemo(() => normalizeTopics(topics), [topics]);
  const key = normalized.join(',');
  useSyncExternalStore(subscribeWords, getWordsVersion, getWordsVersion);

  useEffect(() => {
    let cancelled = false;
    loadTopics(normalized).catch(() => {
      /* ошибка загрузки чанка — слова останутся null, UI покажет заглушку */
    });
    return () => {
      cancelled = true;
      void cancelled;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const words = getLoadedWords(normalized);
  return { words, loading: words === null };
}
