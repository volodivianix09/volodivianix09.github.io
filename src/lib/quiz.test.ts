import { describe, expect, it } from 'vitest';
import type { Direction, Word } from '../types';
import {
  blankExample,
  buildChoiceQuestion,
  checkTypedAnswer,
  mixFormats,
  normalizeAnswer,
} from './quiz';

/** Детерминированный ГПСЧ (LCG) для проверки воспроизводимости. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function makeWord(id: string, over: Partial<Word> = {}): Word {
  return {
    id,
    en: id,
    ru: `перевод-${id}`,
    pos: 'noun',
    level: 'A1',
    topic: 'basics',
    ipa: '',
    ...over,
  };
}

const DIRECTIONS: readonly Direction[] = ['en-ru', 'ru-en'];

describe('quiz: normalizeAnswer', () => {
  it('приводит к нижнему регистру, схлопывает пробелы и заменяет ё на е', () => {
    expect(normalizeAnswer('  Ёжик   в  Тумане  ', 'en-ru')).toBe('ежик в тумане');
    expect(normalizeAnswer('ЁЛКА\tи\nберёза', 'en-ru')).toBe('елка и береза');
    expect(normalizeAnswer('  Hello   World  ', 'ru-en')).toBe('hello world');
  });

  it('убирает финальную пунктуацию, но сохраняет внутреннюю', () => {
    expect(normalizeAnswer('Hello, world!!!', 'ru-en')).toBe('hello, world');
    expect(normalizeAnswer('cat?!.', 'ru-en')).toBe('cat');
    expect(normalizeAnswer('cat ?', 'ru-en')).toBe('cat');
    expect(normalizeAnswer("don't", 'ru-en')).toBe("don't");
    expect(normalizeAnswer('Дом...', 'en-ru')).toBe('дом');
  });

  it('для английского убирает ведущие артикли a/an/the и to', () => {
    expect(normalizeAnswer('The  Cat!', 'ru-en')).toBe('cat');
    expect(normalizeAnswer('an apple', 'ru-en')).toBe('apple');
    expect(normalizeAnswer('A dog.', 'ru-en')).toBe('dog');
    expect(normalizeAnswer('to go', 'ru-en')).toBe('go');
    expect(normalizeAnswer('To  swim.', 'ru-en')).toBe('swim');
    expect(normalizeAnswer('to the store', 'ru-en')).toBe('store');
    expect(normalizeAnswer('To be, or not to be!', 'ru-en')).toBe('be, or not to be');
  });

  it('для en-ru артикли и to не трогает', () => {
    expect(normalizeAnswer('the cat', 'en-ru')).toBe('the cat');
    expect(normalizeAnswer('to go', 'en-ru')).toBe('to go');
    expect(normalizeAnswer('  Ан  apple ', 'en-ru')).toBe('ан apple');
  });

  it('пустая строка, пробелы и одна пунктуация дают пустую строку', () => {
    expect(normalizeAnswer('', 'ru-en')).toBe('');
    expect(normalizeAnswer('   \t\n ', 'ru-en')).toBe('');
    expect(normalizeAnswer('?!...', 'en-ru')).toBe('');
    expect(normalizeAnswer('...', 'ru-en')).toBe('');
  });

  it('без направления работает как для английского', () => {
    expect(normalizeAnswer('The Cat!')).toBe('cat');
    expect(normalizeAnswer('to go')).toBe('go');
  });
});

describe('quiz: checkTypedAnswer', () => {
  const dog = makeWord('dog', { en: 'dog', ru: 'собака', altRu: ['пёс'] });
  const go = makeWord('go', { en: 'go', ru: 'идти', pos: 'verb' });
  const cat = makeWord('cat', { en: 'cat', ru: 'кот' });
  const friend = makeWord('friend', { en: 'friend', ru: 'друг' });
  const speak = makeWord('speak', {
    en: 'speak',
    ru: 'говорить',
    altRu: ['разговаривать'],
    pos: 'verb',
  });

  it('en-ru: засчитывает ru с точностью до регистра, пробелов и пунктуации', () => {
    expect(checkTypedAnswer('  Собака! ', dog, 'en-ru')).toBe('correct');
    expect(checkTypedAnswer('СОБАКА', dog, 'en-ru')).toBe('correct');
  });

  it('en-ru: засчитывает любой altRu, в том числе с ё', () => {
    expect(checkTypedAnswer('Пёс', dog, 'en-ru')).toBe('correct');
    expect(checkTypedAnswer('пес!', dog, 'en-ru')).toBe('correct');
  });

  it('ru-en: засчитывает en с артиклем, to и пунктуацией', () => {
    expect(checkTypedAnswer('To go!', go, 'ru-en')).toBe('correct');
    expect(checkTypedAnswer('GO', go, 'ru-en')).toBe('correct');
    expect(checkTypedAnswer('The cat.', cat, 'ru-en')).toBe('correct');
  });

  it('ru-en: русский перевод вместо английского — wrong', () => {
    expect(checkTypedAnswer('собака', dog, 'ru-en')).toBe('wrong');
    expect(checkTypedAnswer('идти', go, 'ru-en')).toBe('wrong');
  });

  it('close: одна опечатка (замена, вставка, удаление) при длине >= 5', () => {
    expect(checkTypedAnswer('сабака', dog, 'en-ru')).toBe('close');
    expect(checkTypedAnswer('собакка', dog, 'en-ru')).toBe('close');
    expect(checkTypedAnswer('собак', dog, 'en-ru')).toBe('close');
    expect(checkTypedAnswer('frend', friend, 'ru-en')).toBe('close');
    expect(checkTypedAnswer('frind', friend, 'ru-en')).toBe('close');
    expect(checkTypedAnswer('friennd', friend, 'ru-en')).toBe('close');
    expect(checkTypedAnswer('friends', friend, 'ru-en')).toBe('close');
    expect(checkTypedAnswer('Frend!', friend, 'ru-en')).toBe('close');
  });

  it('close: расстояние 2 и больше — wrong (включая перестановку букв)', () => {
    // Перестановка соседних букв по Левенштейну — две замены, то есть расстояние 2.
    expect(checkTypedAnswer('freind', friend, 'ru-en')).toBe('wrong');
    expect(checkTypedAnswer('frends', friend, 'ru-en')).toBe('wrong');
    expect(checkTypedAnswer('коровка', dog, 'en-ru')).toBe('wrong');
    expect(checkTypedAnswer('сабка', dog, 'en-ru')).toBe('wrong');
  });

  it('close: короткие слова (до 5 букв) никогда не считаются близкими', () => {
    expect(checkTypedAnswer('cut', cat, 'ru-en')).toBe('wrong');
    expect(checkTypedAnswer('дат', cat, 'en-ru')).toBe('wrong');
    expect(checkTypedAnswer('кит', cat, 'en-ru')).toBe('wrong');
    // Ввод короче 5 букв — не close, даже если отличие от длинного слова в одну букву.
    expect(checkTypedAnswer('aple', makeWord('apple', { en: 'apple', ru: 'яблоко' }), 'ru-en')).toBe(
      'wrong',
    );
    // Обе строки длиной >= 5 — close.
    expect(checkTypedAnswer('apples', makeWord('apple', { en: 'apple', ru: 'яблоко' }), 'ru-en')).toBe(
      'close',
    );
  });

  it('close: опечатка в altRu тоже близкая', () => {
    expect(checkTypedAnswer('разговариват', speak, 'en-ru')).toBe('close');
    expect(checkTypedAnswer('разгаваривать', speak, 'en-ru')).toBe('close');
    expect(checkTypedAnswer('разгавариват', speak, 'en-ru')).toBe('wrong');
  });

  it('пустой ввод и неправильный перевод — wrong', () => {
    expect(checkTypedAnswer('', dog, 'en-ru')).toBe('wrong');
    expect(checkTypedAnswer('   ', dog, 'en-ru')).toBe('wrong');
    expect(checkTypedAnswer('...', dog, 'en-ru')).toBe('wrong');
    expect(checkTypedAnswer('кошка', dog, 'en-ru')).toBe('wrong');
    expect(checkTypedAnswer('dog', dog, 'en-ru')).toBe('wrong');
  });
});

describe('quiz: buildChoiceQuestion', () => {
  const dog = makeWord('dog', { en: 'dog', ru: 'собака', altRu: ['пёс'] });
  const pool: Word[] = [
    makeWord('cat', { en: 'cat', ru: 'кошка' }),
    makeWord('run', { en: 'run', ru: 'бежать', pos: 'verb' }),
    makeWord('big', { en: 'big', ru: 'большой', pos: 'adjective' }),
    makeWord('happy', { en: 'happy', ru: 'счастливый', pos: 'adjective', topic: 'emotions' }),
    makeWord('city', { en: 'city', ru: 'город', topic: 'city' }),
  ];

  it('en-ru: prompt — английское слово, answer — ru, 4 уникальных варианта перевода', () => {
    const q = buildChoiceQuestion(dog, pool, 'en-ru', seeded(1));
    expect(q.prompt).toBe('dog');
    expect(q.answer).toBe('собака');
    expect(q.options).toHaveLength(4);
    expect(new Set(q.options).size).toBe(4);
    expect(q.options).toContain('собака');
    expect(q.correctIndex).toBeGreaterThanOrEqual(0);
    expect(q.correctIndex).toBeLessThan(4);
    expect(q.options[q.correctIndex]).toBe('собака');
    const allowed = new Set(['собака', 'кошка', 'бежать', 'большой', 'счастливый', 'город']);
    expect(q.options.every((o) => allowed.has(o))).toBe(true);
    // altRu — допустимый ответ при печати, но не вариант в списке.
    expect(q.options).not.toContain('пёс');
  });

  it('ru-en: prompt — русское слово, answer и варианты — английские переводы', () => {
    const q = buildChoiceQuestion(dog, pool, 'ru-en', seeded(1));
    expect(q.prompt).toBe('собака');
    expect(q.answer).toBe('dog');
    expect(q.options).toHaveLength(4);
    expect(q.options[q.correctIndex]).toBe('dog');
    const allowed = new Set(['dog', 'cat', 'run', 'big', 'happy', 'city']);
    expect(q.options.every((o) => allowed.has(o))).toBe(true);
    expect(q.options.filter((o) => o === 'dog')).toHaveLength(1);
    // Кириллицы среди вариантов нет.
    expect(q.options.every((o) => /^[a-z]+$/.test(o))).toBe(true);
  });

  it('детерминирован при одинаковом rng и зависит от seed', () => {
    for (const direction of DIRECTIONS) {
      const a = buildChoiceQuestion(dog, pool, direction, seeded(42));
      const b = buildChoiceQuestion(dog, pool, direction, seeded(42));
      const c = buildChoiceQuestion(dog, pool, direction, seeded(43));
      expect(a).toEqual(b);
      expect([...a.options].sort()).toEqual([...c.options].sort());
      expect(a.options).not.toEqual(c.options);
    }
  });

  it('не мутирует pool и слово, вызов с rng = 0 и 0.999 корректен', () => {
    const frozenPool = Object.freeze(pool.map((w) => Object.freeze({ ...w })));
    const snapshot = frozenPool.map((w) => ({ ...w }));
    const wordCopy = { ...dog };
    for (const rng of [() => 0, () => 0.999, seeded(7)]) {
      const q = buildChoiceQuestion(dog, frozenPool, 'en-ru', rng);
      expect(q.options).toHaveLength(4);
      expect(new Set(q.options).size).toBe(4);
      expect(q.options[q.correctIndex]).toBe(q.answer);
    }
    expect(frozenPool.map((w) => ({ ...w }))).toEqual(snapshot);
    expect(dog).toEqual(wordCopy);
  });

  it('исключает правильный ответ, его altRu-синонимы и нормализационные дубли ответа', () => {
    const speak = makeWord('speak', {
      en: 'speak',
      ru: 'говорить',
      altRu: ['разговаривать', 'болтать'],
      pos: 'verb',
      topic: 'people',
    });
    const words: Word[] = [
      makeWord('talk', { en: 'talk', ru: 'разговаривать', pos: 'verb', topic: 'people' }),
      makeWord('chat', { en: 'chat', ru: 'Болтать!', pos: 'verb', topic: 'people' }),
      makeWord('dup', { en: 'dup', ru: 'Говорить!', pos: 'verb', topic: 'people' }),
      makeWord('say', { en: 'say', ru: 'сказать', pos: 'verb', topic: 'people' }),
      makeWord('tell', { en: 'tell', ru: 'рассказывать', pos: 'verb', topic: 'people' }),
      makeWord('ask', { en: 'ask', ru: 'спрашивать', pos: 'verb', topic: 'people' }),
    ];
    for (let seed = 1; seed <= 20; seed++) {
      const q = buildChoiceQuestion(speak, words, 'en-ru', seeded(seed));
      expect(q.options).toHaveLength(4);
      expect(new Set(q.options).size).toBe(4);
      expect(q.options).toContain('говорить');
      expect(q.options).not.toContain('разговаривать');
      expect(q.options).not.toContain('Болтать!');
      expect(q.options).not.toContain('Говорить!');
      expect([...q.options].sort()).toEqual(
        ['говорить', 'сказать', 'рассказывать', 'спрашивать'].sort(),
      );
      expect(q.options[q.correctIndex]).toBe('говорить');
    }
  });

  it('дедуплицирует варианты после нормализации (регистр, ё, пунктуация)', () => {
    const tree = makeWord('tree', { en: 'tree', ru: 'дерево', topic: 'nature' });
    const words: Word[] = [
      makeWord('fir', { en: 'fir', ru: 'ёлка', topic: 'nature' }),
      makeWord('spruce', { en: 'spruce', ru: 'Елка!', topic: 'nature' }),
      makeWord('birch', { en: 'birch', ru: 'берёза', topic: 'nature' }),
      makeWord('aspen', { en: 'aspen', ru: 'Береза.', topic: 'nature' }),
      makeWord('bush', { en: 'bush', ru: 'куст', topic: 'nature' }),
    ];
    const q = buildChoiceQuestion(tree, words, 'en-ru', seeded(5));
    expect(q.options).toHaveLength(4);
    expect(new Set(q.options).size).toBe(4);
    const normalized = q.options.map((o) => normalizeAnswer(o, 'en-ru'));
    expect(new Set(normalized).size).toBe(4);
    expect(normalized).toContain('дерево');
    expect(normalized).toContain('куст');
    // Из пары «ёлка/Елка!» и «берёза/Береза.» попадает ровно один представитель.
    expect(normalized.filter((o) => o === 'елка')).toHaveLength(1);
    expect(normalized.filter((o) => o === 'береза')).toHaveLength(1);
    expect(q.options[q.correctIndex]).toBe('дерево');
  });

  it('приоритет дистракторов: та же pos+topic → та же pos → тот же topic → любой', () => {
    const word = makeWord('dog', { en: 'dog', ru: 'собака', pos: 'noun', topic: 'basics', level: 'A1' });
    const samePosTopic = makeWord('p1', { ru: 'лайка', pos: 'noun', topic: 'basics', level: 'B2' });
    const samePos = makeWord('p2', { ru: 'поездка', pos: 'noun', topic: 'travel', level: 'A1' });
    const sameTopic = makeWord('p3', { ru: 'бежать', pos: 'verb', topic: 'basics', level: 'A1' });
    const anyWord = makeWord('p4', { ru: 'лететь', pos: 'verb', topic: 'travel', level: 'A1' });
    // Порядок в pool намеренно «худший» — приоритет не должен зависеть от него.
    const words = [anyWord, sameTopic, samePos, samePosTopic];
    for (let seed = 1; seed <= 20; seed++) {
      const q = buildChoiceQuestion(word, words, 'en-ru', seeded(seed));
      expect(q.options).toHaveLength(4);
      expect([...q.options].sort()).toEqual(['бежать', 'лайка', 'поездка', 'собака']);
      expect(q.options).not.toContain('лететь');
    }
  });

  it('внутри приоритетной группы сначала берёт слова того же уровня', () => {
    const word = makeWord('dog', { en: 'dog', ru: 'собака', pos: 'noun', topic: 'basics', level: 'A1' });
    const words: Word[] = [
      makeWord('a1', { ru: 'щенок', pos: 'noun', topic: 'basics', level: 'A1' }),
      makeWord('a2', { ru: 'лайка', pos: 'noun', topic: 'basics', level: 'A1' }),
      makeWord('a3', { ru: 'овчарка', pos: 'noun', topic: 'basics', level: 'A1' }),
      makeWord('b1', { ru: 'боксёр', pos: 'noun', topic: 'basics', level: 'B2' }),
      makeWord('b2', { ru: 'терьер', pos: 'noun', topic: 'basics', level: 'B2' }),
    ];
    for (let seed = 1; seed <= 20; seed++) {
      const q = buildChoiceQuestion(word, words, 'en-ru', seeded(seed));
      expect(q.options).toHaveLength(4);
      expect([...q.options].sort()).toEqual(['лайка', 'овчарка', 'собака', 'щенок'].sort());
    }
  });

  it('малый pool: добирает сколько есть, но всегда >= 2 при наличии дистрактора', () => {
    const word = makeWord('dog', { en: 'dog', ru: 'собака', altRu: ['пёс'] });

    // Два подходящих дистрактора и один синоним, который не годится.
    const two = [
      makeWord('cat', { ru: 'кошка' }),
      makeWord('cow', { ru: 'корова' }),
      makeWord('hound', { ru: 'пёс' }),
    ];
    const q2 = buildChoiceQuestion(word, two, 'en-ru', seeded(2));
    expect(q2.options).toHaveLength(3);
    expect(new Set(q2.options).size).toBe(3);
    expect([...q2.options].sort()).toEqual(['кошка', 'корова', 'собака'].sort());
    expect(q2.options[q2.correctIndex]).toBe('собака');

    // Один подходящий дистрактор и дубли ответа.
    const one = [
      makeWord('cat', { ru: 'кошка' }),
      makeWord('dog2', { ru: 'Собака!' }),
      makeWord('dog3', { ru: 'собака' }),
    ];
    const q1 = buildChoiceQuestion(word, one, 'en-ru', seeded(2));
    expect(q1.options).toHaveLength(2);
    expect([...q1.options].sort()).toEqual(['кошка', 'собака']);
    expect(q1.options[q1.correctIndex]).toBe('собака');

    // Подходящих дистракторов нет вовсе: только правильный ответ.
    const onlySynonyms = [makeWord('hound', { ru: 'пёс' }), makeWord('dog2', { ru: 'собака' })];
    const q0 = buildChoiceQuestion(word, onlySynonyms, 'en-ru', seeded(2));
    expect(q0.options).toEqual(['собака']);
    expect(q0.correctIndex).toBe(0);

    // Пустой pool.
    const empty = buildChoiceQuestion(word, [], 'en-ru', seeded(2));
    expect(empty.options).toEqual(['собака']);
    expect(empty.correctIndex).toBe(0);

    // ru-en: один подходящий дистрактор.
    const ruEn = buildChoiceQuestion(
      word,
      [makeWord('cat', { en: 'cat', ru: 'кошка' }), makeWord('dog2', { en: 'Dog!', ru: 'пёс' })],
      'ru-en',
      seeded(2),
    );
    expect(ruEn.options).toHaveLength(2);
    expect([...ruEn.options].sort()).toEqual(['cat', 'dog']);
    expect(ruEn.options[ruEn.correctIndex]).toBe('dog');
  });

  it('игнорирует пустые переводы, своё же слово в pool и кандидата с ответом в altRu', () => {
    const large = makeWord('large', { en: 'large', ru: 'большой', pos: 'adjective' });
    const words: Word[] = [
      { ...large },
      makeWord('empty', { en: 'empty', ru: '   ', pos: 'adjective' }),
      // «огромный» — тоже допустимый перевод large, поэтому не дистрактор.
      makeWord('big', { en: 'big', ru: 'огромный', altRu: ['большой'], pos: 'adjective' }),
      makeWord('small', { en: 'small', ru: 'маленький', pos: 'adjective' }),
      makeWord('tall', { en: 'tall', ru: 'высокий', pos: 'adjective' }),
      makeWord('old', { en: 'old', ru: 'старый', pos: 'adjective' }),
    ];
    for (let seed = 1; seed <= 15; seed++) {
      const q = buildChoiceQuestion(large, words, 'en-ru', seeded(seed));
      expect(q.options).toHaveLength(4);
      expect(new Set(q.options).size).toBe(4);
      expect(q.options[q.correctIndex]).toBe('большой');
      expect(q.options.filter((o) => o === 'большой')).toHaveLength(1);
      expect(q.options).not.toContain('огромный');
      expect(q.options).not.toContain('   ');
      expect([...q.options].sort()).toEqual(['большой', 'высокий', 'маленький', 'старый'].sort());
    }
  });

  it('инварианты на большом pool: ровно один правильный вариант, длина 4', () => {
    const topics = ['basics', 'food', 'travel', 'city', 'work', 'nature'] as const;
    const poses = ['noun', 'verb', 'adjective', 'adverb'] as const;
    const words: Word[] = Array.from({ length: 40 }, (_, i) =>
      makeWord(`w${i}`, {
        en: `word${i}`,
        ru: `слово${i}`,
        pos: poses[i % poses.length],
        topic: topics[i % topics.length],
        level: i % 2 === 0 ? 'A1' : 'B1',
      }),
    );
    const target = words[0];
    for (const direction of DIRECTIONS) {
      const answer = direction === 'en-ru' ? target.ru : target.en;
      const answerNorm = normalizeAnswer(answer, direction);
      for (let seed = 1; seed <= 25; seed++) {
        const q = buildChoiceQuestion(target, words, direction, seeded(seed * 17));
        expect(q.options).toHaveLength(4);
        expect(new Set(q.options).size).toBe(4);
        expect(q.options).toContain(answer);
        expect(q.options[q.correctIndex]).toBe(answer);
        expect(q.options.filter((o) => normalizeAnswer(o, direction) === answerNorm)).toHaveLength(1);
      }
    }
  });
});

describe('quiz: blankExample', () => {
  it('заменяет обычное слово на ____, сохраняя пунктуацию и регистр остального текста', () => {
    const book = makeWord('book', { en: 'book', exampleEn: 'I read a book, then another book.' });
    expect(blankExample(book)).toBe('I read a ____, then another book.');

    const london = makeWord('london', { en: 'london', exampleEn: 'London is the capital of Britain.' });
    expect(blankExample(london)).toBe('____ is the capital of Britain.');

    const sun = makeWord('sun', { en: 'sun', exampleEn: 'The SUN rises in the east.' });
    expect(blankExample(sun)).toBe('The ____ rises in the east.');
  });

  it('распознаёт простые словоформы -s/-es/-ed/-ing', () => {
    const cases: Array<[Word, string]> = [
      [makeWord('cat', { en: 'cat', exampleEn: 'Cats sleep all day.' }), '____ sleep all day.'],
      [makeWord('watch', { en: 'watch', exampleEn: 'She watches TV every day.' }), 'She ____ TV every day.'],
      [makeWord('walk', { en: 'walk', exampleEn: 'We walked home.' }), 'We ____ home.'],
      [makeWord('walk', { en: 'walk', exampleEn: 'I am walking now.' }), 'I am ____ now.'],
      [makeWord('study', { en: 'study', exampleEn: 'He studies hard.' }), 'He ____ hard.'],
      [makeWord('study', { en: 'study', exampleEn: 'She studied late.' }), 'She ____ late.'],
      [makeWord('stop', { en: 'stop', exampleEn: 'The bus stopped here.' }), 'The bus ____ here.'],
      [makeWord('stop', { en: 'stop', exampleEn: 'It is stopping now.' }), 'It is ____ now.'],
      [makeWord('make', { en: 'make', exampleEn: 'She is making tea.' }), 'She is ____ tea.'],
      [makeWord('close', { en: 'close', exampleEn: 'The shop closed early.' }), 'The shop ____ early.'],
    ];
    for (const [word, expected] of cases) {
      expect(blankExample(word)).toBe(expected);
    }
  });

  it('использует word.forms, если они заданы (неправильные формы)', () => {
    const go = makeWord('go', {
      en: 'go',
      forms: ['went', 'gone', 'goes', 'going'],
      exampleEn: 'He went home yesterday.',
    });
    expect(blankExample(go)).toBe('He ____ home yesterday.');

    const goGone = makeWord('go', {
      en: 'go',
      forms: ['went', 'gone'],
      exampleEn: 'She has gone already.',
    });
    expect(blankExample(goGone)).toBe('She has ____ already.');

    const irregular = makeWord('child', {
      en: 'child',
      forms: ['children'],
      exampleEn: 'The children play outside.',
    });
    expect(blankExample(irregular)).toBe('The ____ play outside.');
  });

  it('для фраз (en с пробелом) ищет всю фразу целиком без учёта регистра', () => {
    const lookAfter = makeWord('look-after', { en: 'look after', exampleEn: 'Please look after my dog.' });
    expect(blankExample(lookAfter)).toBe('Please ____ my dog.');

    const upper = makeWord('look-after', { en: 'look after', exampleEn: 'Can you LOOK AFTER it?' });
    expect(blankExample(upper)).toBe('Can you ____ it?');

    const atStart = makeWord('look-after', { en: 'look after', exampleEn: 'Look after yourself!' });
    expect(blankExample(atStart)).toBe('____ yourself!');

    const twice = makeWord('look-after', {
      en: 'look after',
      exampleEn: 'Look after him and look after her.',
    });
    expect(blankExample(twice)).toBe('____ him and look after her.');

    // Части фразы по отдельности не заменяются.
    const partial = makeWord('look-after', { en: 'look after', exampleEn: 'I look at the after party.' });
    expect(blankExample(partial)).toBeNull();

    const padded = makeWord('look-after', { en: '  look after  ', exampleEn: 'Please look after my dog.' });
    expect(blankExample(padded)).toBe('Please ____ my dog.');
  });

  it('не ломает слово внутри другого слова (границы слова)', () => {
    const art = makeWord('art', { en: 'art', exampleEn: 'Start the car.' });
    expect(blankExample(art)).toBeNull();

    const he = makeWord('he', { en: 'he', exampleEn: 'The cat is here.' });
    expect(blankExample(he)).toBeNull();

    const cat = makeWord('cat', { en: 'cat', exampleEn: 'The bcat sat.' });
    expect(blankExample(cat)).toBeNull();

    const inWord = makeWord('in', { en: 'in', exampleEn: "It's inside the box." });
    expect(blankExample(inWord)).toBeNull();

    // «car» внутри «careful» пропускается, а отдельное слово дальше — заменяется.
    const car = makeWord('car', { en: 'car', exampleEn: 'Be careful with the car.' });
    expect(blankExample(car)).toBe('Be careful with the ____.');

    // Дефис считается границей слова.
    const book = makeWord('book', { en: 'book', exampleEn: 'A book-like thing.' });
    expect(blankExample(book)).toBe('A ____-like thing.');
  });

  it('возвращает null, если примера нет или слово в нём не найдено', () => {
    expect(blankExample(makeWord('a', { en: 'a' }))).toBeNull();
    expect(blankExample(makeWord('a', { en: 'a', exampleEn: '' }))).toBeNull();
    expect(blankExample(makeWord('a', { en: 'a', exampleEn: '   ' }))).toBeNull();
    expect(blankExample(makeWord('elephant', { en: 'elephant', exampleEn: 'The cat sat on the mat.' }))).toBeNull();
    expect(blankExample(makeWord('empty', { en: '   ', exampleEn: 'Some text.' }))).toBeNull();
  });

  it('не мутирует слово и массив forms', () => {
    const forms = ['went', 'gone'];
    const word: Word = Object.freeze({
      ...makeWord('go', { en: 'go', forms, exampleEn: 'He went home.' }),
    });
    const snapshot = { ...word, forms: [...forms] };
    expect(blankExample(word)).toBe('He ____ home.');
    expect(forms).toEqual(['went', 'gone']);
    expect({ ...word, forms: [...(word.forms ?? [])] }).toEqual(snapshot);
  });
});

describe('quiz: mixFormats', () => {
  it('возвращает циклическую последовательность cards → choice → typing → listening', () => {
    expect(mixFormats(4)).toEqual(['cards', 'choice', 'typing', 'listening']);
    expect(mixFormats(8)).toEqual([
      'cards',
      'choice',
      'typing',
      'listening',
      'cards',
      'choice',
      'typing',
      'listening',
    ]);
    expect(mixFormats(6)).toEqual(['cards', 'choice', 'typing', 'listening', 'cards', 'choice']);
  });

  it('корректно обрабатывает длину 0, 1, отрицательные, дробные и нечисловые значения', () => {
    expect(mixFormats(0)).toEqual([]);
    expect(mixFormats(-5)).toEqual([]);
    expect(mixFormats(Number.NaN)).toEqual([]);
    expect(mixFormats(Number.POSITIVE_INFINITY)).toEqual([]);
    expect(mixFormats(1)).toEqual(['cards']);
    expect(mixFormats(2)).toEqual(['cards', 'choice']);
    expect(mixFormats(5)).toEqual(['cards', 'choice', 'typing', 'listening', 'cards']);
    expect(mixFormats(5.9)).toHaveLength(5);
    expect(mixFormats(0.5)).toEqual([]);
  });

  it('каждый вызов возвращает новый независимый массив', () => {
    const first = mixFormats(4);
    first.push('mixed');
    first[0] = 'typing';
    expect(mixFormats(4)).toEqual(['cards', 'choice', 'typing', 'listening']);
    expect(mixFormats(4)).not.toBe(mixFormats(4));
  });
});
