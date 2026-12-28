import type { Level, TopicId, Word } from '../types';
import { TOPICS } from './topics';
import statsJson from './stats.json';

export interface TopicDataStat {
  total: number;
  levels: Record<Level, number>;
}

interface DataStats {
  total: number;
  topics: Record<TopicId, TopicDataStat>;
}

/** Агрегированная статистика базы (генерируется scripts/merge-data.mjs). */
export const DATA_STATS = statsJson as unknown as DataStats;
export const WORDS_TOTAL = DATA_STATS.total;
export const TOPIC_STATS = DATA_STATS.topics;
export const ALL_TOPIC_IDS: TopicId[] = TOPICS.map((t) => t.id);

/**
 * База разбита по темам и подгружается лениво: на старте нужны только
 * stats.json и выбранные темы, а не все 5000+ слов.
 */
const loaders: Record<TopicId, () => Promise<{ default: unknown }>> = {
  basics: () => import('./topics/basics.json'),
  people: () => import('./topics/people.json'),
  emotions: () => import('./topics/emotions.json'),
  food: () => import('./topics/food.json'),
  travel: () => import('./topics/travel.json'),
  city: () => import('./topics/city.json'),
  home: () => import('./topics/home.json'),
  work: () => import('./topics/work.json'),
  nature: () => import('./topics/nature.json'),
  body: () => import('./topics/body.json'),
  time: () => import('./topics/time.json'),
  tech: () => import('./topics/tech.json'),
};

const topicCache = new Map<TopicId, Word[]>();
const pending = new Map<TopicId, Promise<Word[]>>();
const combinedCache = new Map<string, Word[]>();
const wordIndex = new Map<string, Word>();
const listeners = new Set<() => void>();
let version = 0;

export function subscribeWords(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getWordsVersion(): number {
  return version;
}

function emit() {
  version += 1;
  combinedCache.clear();
  for (const listener of [...listeners]) listener();
}

/** Пустой список тем означает «все темы»; лишние и повторяющиеся id отбрасываются. */
export function normalizeTopics(topics: readonly TopicId[]): TopicId[] {
  const valid = topics.filter((t) => ALL_TOPIC_IDS.includes(t));
  return valid.length > 0 ? [...new Set(valid)] : ALL_TOPIC_IDS;
}

export function loadTopic(topic: TopicId): Promise<Word[]> {
  const hit = topicCache.get(topic);
  if (hit) return Promise.resolve(hit);
  const inFlight = pending.get(topic);
  if (inFlight) return inFlight;
  const request = loaders[topic]()
    .then((mod) => {
      const words = mod.default as Word[];
      topicCache.set(topic, words);
      for (const w of words) wordIndex.set(w.id, w);
      pending.delete(topic);
      emit();
      return words;
    })
    .catch((err) => {
      pending.delete(topic);
      throw err;
    });
  pending.set(topic, request);
  return request;
}

export async function loadTopics(topics: readonly TopicId[]): Promise<Word[]> {
  const ids = normalizeTopics(topics);
  await Promise.all(ids.map(loadTopic));
  return getLoadedWords(ids) ?? [];
}

export function loadAllWords(): Promise<Word[]> {
  return loadTopics(ALL_TOPIC_IDS);
}

/** Синхронно возвращает слова, если все нужные темы уже загружены, иначе null. */
export function getLoadedWords(topics: readonly TopicId[]): Word[] | null {
  const ids = normalizeTopics(topics);
  const key = ids.slice().sort().join(',');
  const cached = combinedCache.get(key);
  if (cached) return cached;
  if (!ids.every((id) => topicCache.has(id))) return null;
  const combined = ids.flatMap((id) => topicCache.get(id) as Word[]);
  combinedCache.set(key, combined);
  return combined;
}

export function isTopicLoaded(topic: TopicId): boolean {
  return topicCache.has(topic);
}

export function getWord(id: string): Word | undefined {
  return wordIndex.get(id);
}

/** Тема слова по его id (формат id: `<topic>-<номер>`). */
export function topicOfWordId(id: string): TopicId | null {
  const prefix = id.split('-')[0];
  return (ALL_TOPIC_IDS as string[]).includes(prefix) ? (prefix as TopicId) : null;
}
