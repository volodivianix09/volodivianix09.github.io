/**
 * Упражнения для режимов «выбор перевода», «печать» и «пропуск в примере».
 * Все функции чистые: входные массивы и объекты не мутируются.
 */
import type { Direction, SessionFormat, Word } from '../types';
import { shuffle } from './deck';

export interface ChoiceQuestion {
  /** То, что видит пользователь: слово на языке вопроса. */
  prompt: string;
  /** Правильный ответ (перевод). */
  answer: string;
  /** 4 варианта ответа (переводы), перемешанные; ровно один правильный. */
  options: string[];
  correctIndex: number;
}

const MAX_OPTIONS = 4;
const CLOSE_MIN_LENGTH = 5;
/** Символы, которые считаются частью слова при поиске пропуска в примере. */
const WORD_CHAR = "\\p{L}\\p{N}'’";
const FORMAT_CYCLE: readonly SessionFormat[] = ['cards', 'choice', 'typing', 'listening'];

/** Перевод слова в нужном направлении: ru — для en-ru, en — для ru-en. */
function translationOf(word: Word, direction: Direction): string {
  return direction === 'en-ru' ? word.ru : word.en;
}

/**
 * Нормализация ответа: trim, lower, ё→е, схлопнуть пробелы, убрать финальную
 * пунктуацию; для английских ответов (direction не 'en-ru') — ведущие артикли
 * «a/an/the» и ведущее «to » (ответы вида «to go»).
 */
export function normalizeAnswer(text: string, direction?: Direction): string {
  let value = text.toLowerCase().replace(/ё/g, 'е').replace(/\u00a0/g, ' ');
  value = value.replace(/\s+/g, ' ').trim();

  // Финальная пунктуация: повторяем, чтобы убрать «cat ?!» и подобные хвосты.
  let previous = '';
  while (value !== previous) {
    previous = value;
    value = value.replace(/[\p{P}]+$/u, '').trim();
  }

  if (direction !== 'en-ru') {
    let changed = true;
    while (changed) {
      changed = false;
      // Артикль убираем только перед другим словом: «a» или «the» сами по себе остаются.
      const withoutArticle = value.replace(/^(?:a|an|the)\s+/, '');
      if (withoutArticle !== value && withoutArticle.length > 0) {
        value = withoutArticle;
        changed = true;
      }
      const withoutTo = value.replace(/^to\s+/, '');
      if (withoutTo !== value && withoutTo.length > 0) {
        value = withoutTo;
        changed = true;
      }
    }
  }

  return value.trim();
}

/** Расстояние Левенштейна (вставки, удаления, замены). */
function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let prev: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr: number[] = new Array<number>(b.length + 1).fill(0);

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }

  return prev[b.length];
}

/**
 * Проверка печатного ответа:
 *  - 'correct' — совпал с ru или любым altRu (en-ru) либо с en (ru-en) после нормализации;
 *  - 'close' — расстояние Левенштейна <= 1, если обе строки длиной >= 5;
 *  - 'wrong' — иначе.
 */
export function checkTypedAnswer(
  input: string,
  word: Word,
  direction: Direction,
): 'correct' | 'close' | 'wrong' {
  const normalizedInput = normalizeAnswer(input, direction);
  if (normalizedInput.length === 0) return 'wrong';

  const rawTargets =
    direction === 'en-ru' ? [word.ru, ...(word.altRu ?? [])] : [word.en];
  const targets = rawTargets
    .map((target) => normalizeAnswer(target, direction))
    .filter((target) => target.length > 0);

  if (targets.includes(normalizedInput)) return 'correct';

  if (normalizedInput.length < CLOSE_MIN_LENGTH) return 'wrong';
  for (const target of targets) {
    if (target.length < CLOSE_MIN_LENGTH) continue;
    if (Math.abs(normalizedInput.length - target.length) > 1) continue;
    if (levenshtein(normalizedInput, target) <= 1) return 'close';
  }

  return 'wrong';
}

interface DistractorCandidate {
  translation: string;
  normalized: string;
}

/**
 * Собирает вопрос с 4 вариантами перевода.
 * Дистракторы берутся из pool с приоритетом: та же pos + topic → та же pos →
 * тот же topic → любой; внутри группы предпочитаются слова того же уровня.
 * Варианты не повторяются после нормализации, правильный ответ гарантированно
 * входит в options. Если подходящих слов мало, вариантов будет меньше (но не
 * меньше двух, пока есть хотя бы один допустимый дистрактор).
 */
export function buildChoiceQuestion(
  word: Word,
  pool: readonly Word[],
  direction: Direction,
  rng: () => number = Math.random,
): ChoiceQuestion {
  const prompt = direction === 'en-ru' ? word.en : word.ru;
  const answer = translationOf(word, direction);
  const normalizedAnswer = normalizeAnswer(answer, direction);

  // Что нельзя показывать дистрактором: сам ответ и его допустимые синонимы.
  const forbidden = new Set<string>([normalizedAnswer]);
  if (direction === 'en-ru') {
    for (const alt of word.altRu ?? []) {
      forbidden.add(normalizeAnswer(alt, direction));
    }
  }

  const buckets: Word[][] = [[], [], [], []];
  for (const candidate of pool) {
    if (candidate.id === word.id) continue;
    const translation = translationOf(candidate, direction);
    if (translation.trim().length === 0) continue;

    const normalized = normalizeAnswer(translation, direction);
    if (normalized.length === 0 || forbidden.has(normalized)) continue;

    // Если у кандидата правильный ответ записан синонимом, вариант неоднозначен.
    if (
      direction === 'en-ru' &&
      (candidate.altRu ?? []).some((alt) => normalizeAnswer(alt, direction) === normalizedAnswer)
    ) {
      continue;
    }

    const samePos = candidate.pos === word.pos;
    const sameTopic = candidate.topic === word.topic;
    const bucketIndex = samePos && sameTopic ? 0 : samePos ? 1 : sameTopic ? 2 : 3;
    buckets[bucketIndex].push(candidate);
  }

  // Порядок внутри групп: сначала тот же уровень, затем остальные; каждый
  // подсписок перемешивается переданным rng.
  const ordered: DistractorCandidate[] = [];
  for (const bucket of buckets) {
    const sameLevel: Word[] = [];
    const otherLevel: Word[] = [];
    for (const candidate of bucket) {
      if (candidate.level === word.level) sameLevel.push(candidate);
      else otherLevel.push(candidate);
    }
    for (const candidate of [...shuffle(sameLevel, rng), ...shuffle(otherLevel, rng)]) {
      const translation = translationOf(candidate, direction);
      ordered.push({ translation, normalized: normalizeAnswer(translation, direction) });
    }
  }

  const seen = new Set<string>([normalizedAnswer]);
  const distractors: string[] = [];
  for (const candidate of ordered) {
    if (distractors.length >= MAX_OPTIONS - 1) break;
    if (seen.has(candidate.normalized)) continue;
    seen.add(candidate.normalized);
    distractors.push(candidate.translation);
  }

  const options = shuffle([answer, ...distractors], rng);
  return {
    prompt,
    answer,
    options,
    correctIndex: options.indexOf(answer),
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Простые словоформы английского слова: -s/-es/-ed/-ing и типичные чередования. */
function simpleWordForms(base: string): string[] {
  const low = base.toLowerCase();
  const forms = new Set<string>();
  const add = (form: string): void => {
    if (form.length > 0) forms.add(form);
  };

  add(low);
  add(`${low}s`);
  add(`${low}es`);
  add(`${low}ing`);

  if (/e$/.test(low)) {
    // make → making, close → closed; для «be» «bed» было бы ложным совпадением.
    add(`${low.slice(0, -1)}ing`);
    if (low.length >= 3) add(`${low}d`);
  } else {
    add(`${low}ed`);
  }

  // study → studies, studied (и studying уже добавлено выше).
  if (/[^aeiou]y$/.test(low)) {
    const stem = low.slice(0, -1);
    add(`${stem}ies`);
    add(`${stem}ied`);
  }

  // stop → stopped, stopping; run → running.
  if (low.length >= 3 && /[^aeiou][aeiou][^aeiouwxy]$/.test(low)) {
    const doubled = `${low}${low.slice(-1)}`;
    add(`${doubled}ed`);
    add(`${doubled}ing`);
  }

  // panic → panicked, panicking.
  if (/c$/.test(low)) {
    add(`${low}ked`);
    add(`${low}king`);
  }

  return [...forms];
}

/**
 * Предложение с пропуском: первое вхождение слова (или его словоформы: простые
 * окончания либо word.forms; для фраз — вся фраза целиком) заменяется на "____".
 * Регистр и пунктуация остального текста сохраняются. null — если примера нет
 * или слово в нём не найдено (совпадения внутри других слов не считаются).
 */
export function blankExample(word: Word): string | null {
  const example = word.exampleEn;
  if (example === undefined || example.trim().length === 0) return null;

  const base = word.en.trim();
  if (base.length === 0) return null;

  const candidates = new Set<string>();
  if (/\s/.test(base)) {
    candidates.add(base);
  } else {
    for (const form of simpleWordForms(base)) candidates.add(form);
  }
  for (const form of word.forms ?? []) {
    const trimmed = form.trim();
    if (trimmed.length > 0) candidates.add(trimmed);
  }

  // Длинные варианты раньше коротких: «goes» проверяется до «go».
  const sorted = [...candidates].sort((a, b) => b.length - a.length);
  const boundaryBefore = `(?<![${WORD_CHAR}])`;
  const boundaryAfter = `(?![${WORD_CHAR}])`;

  for (const candidate of sorted) {
    const body = escapeRegExp(candidate).replace(/\s+/g, '\\s+');
    const regex = new RegExp(`${boundaryBefore}(?:${body})${boundaryAfter}`, 'iu');
    const match = regex.exec(example);
    if (match === null) continue;
    return `${example.slice(0, match.index)}____${example.slice(match.index + match[0].length)}`;
  }

  return null;
}

/**
 * Форматы для режима mixed: циклическая последовательность
 * ['cards','choice','typing','listening'] длиной count.
 */
export function mixFormats(count: number): SessionFormat[] {
  if (!Number.isFinite(count) || count <= 0) return [];
  const length = Math.floor(count);
  return Array.from({ length }, (_, index) => FORMAT_CYCLE[index % FORMAT_CYCLE.length]);
}
