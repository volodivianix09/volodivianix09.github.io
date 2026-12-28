import raw from './words.json';
import type { TopicId, Word } from '../types';

export const WORDS = raw as Word[];

export const WORDS_BY_ID: Record<string, Word> = Object.fromEntries(WORDS.map((w) => [w.id, w]));

export function wordsOfTopic(topic: TopicId | 'all'): Word[] {
  return topic === 'all' ? WORDS : WORDS.filter((w) => w.topic === topic);
}

export const TOPIC_COUNTS: Record<string, number> = WORDS.reduce<Record<string, number>>((acc, w) => {
  acc[w.topic] = (acc[w.topic] ?? 0) + 1;
  return acc;
}, {});
