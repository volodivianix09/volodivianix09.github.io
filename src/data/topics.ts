import type { Topic, TopicId } from '../types';

export const TOPICS: Topic[] = [
  { id: 'basics', ru: 'Базовое', en: 'Basics', hue: 55 },
  { id: 'people', ru: 'Люди', en: 'People', hue: 8 },
  { id: 'emotions', ru: 'Чувства', en: 'Emotions', hue: 330 },
  { id: 'food', ru: 'Еда', en: 'Food', hue: 75 },
  { id: 'travel', ru: 'Путешествия', en: 'Travel', hue: 225 },
  { id: 'city', ru: 'Город', en: 'City', hue: 262 },
  { id: 'home', ru: 'Дом и быт', en: 'Home', hue: 160 },
  { id: 'work', ru: 'Работа и учёба', en: 'Work & study', hue: 288 },
  { id: 'nature', ru: 'Природа', en: 'Nature', hue: 138 },
  { id: 'body', ru: 'Здоровье', en: 'Health', hue: 22 },
  { id: 'time', ru: 'Время', en: 'Time', hue: 195 },
  { id: 'tech', ru: 'Технологии', en: 'Technology', hue: 310 },
];

export const TOPIC_BY_ID: Record<TopicId, Topic> = Object.fromEntries(
  TOPICS.map((t) => [t.id, t]),
) as Record<TopicId, Topic>;

export const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'] as const;

export const POS_RU: Record<string, string> = {
  noun: 'существительное',
  verb: 'глагол',
  adjective: 'прилагательное',
  adverb: 'наречие',
  phrase: 'фраза',
  pronoun: 'местоимение',
  preposition: 'предлог',
  conjunction: 'союз',
  numeral: 'числительное',
  interjection: 'междометие',
};

export const POS_SHORT: Record<string, string> = {
  noun: 'сущ.',
  verb: 'глаг.',
  adjective: 'прил.',
  adverb: 'нареч.',
  phrase: 'фраза',
  pronoun: 'мест.',
  preposition: 'предлог',
  conjunction: 'союз',
  numeral: 'числит.',
  interjection: 'межд.',
};
