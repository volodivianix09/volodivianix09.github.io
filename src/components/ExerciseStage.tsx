import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Direction, SwipeDir, Word } from '../types';
import { TOPIC_BY_ID } from '../data/topics';
import { POS_RU } from '../data/topics';
import { blankExample, buildChoiceQuestion, checkTypedAnswer, type ChoiceQuestion } from '../lib/quiz';
import { speak } from '../lib/speech';
import { playFeedback, vibrate } from '../lib/feedback';
import { IconArrowRight, IconBulb, IconCheck, IconRepeat, IconSpeaker, IconX } from './Icons';

export type ExerciseFormat = 'choice' | 'typing' | 'listening';

interface ExerciseStageProps {
  word: Word;
  pool: readonly Word[];
  direction: Direction;
  format: ExerciseFormat;
  sound: boolean;
  haptics: boolean;
  /** Индекс карточки в подходе — для стабильного ключа вопроса. */
  index: number;
  onSwipe: (dir: SwipeDir, wordId: string) => void;
  onUndo: () => void;
  onExit: () => void;
}

function hasSpeech(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

export function ExerciseStage({
  word,
  pool,
  direction,
  format,
  sound,
  haptics,
  index,
  onSwipe,
  onUndo,
  onExit,
}: ExerciseStageProps) {
  const topic = TOPIC_BY_ID[word.topic];
  const committed = useRef(false);
  const timer = useRef<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [typed, setTyped] = useState('');
  const [typedState, setTypedState] = useState<'idle' | 'correct' | 'close' | 'wrong'>('idle');
  const [showIpa, setShowIpa] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const nextBtnRef = useRef<HTMLButtonElement>(null);

  // Вопросы строятся один раз на карточку.
  const question: ChoiceQuestion | null = useMemo(() => {
    if (format === 'typing') return null;
    const dir: Direction = format === 'listening' ? 'en-ru' : direction;
    return buildChoiceQuestion(word, pool, dir, mulberry32(hash(`${word.id}-${index}`)));
  }, [format, word, pool, direction, index]);

  const cloze = useMemo(() => (format === 'typing' ? blankExample(word) : null), [format, word]);

  const commit = useCallback(
    (dir: SwipeDir, delay: number) => {
      if (committed.current) return;
      committed.current = true;
      timer.current = window.setTimeout(() => onSwipe(dir, word.id), delay);
    },
    [onSwipe, word.id],
  );

  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    [],
  );

  // Аудирование: озвучиваем слово при показе карточки.
  useEffect(() => {
    if (format !== 'listening') return;
    const t = window.setTimeout(() => speak(word.en), 180);
    return () => window.clearTimeout(t);
  }, [format, word.en]);

  // Печать: фокус в поле ввода; при неверном ответе — на кнопку «Дальше».
  useEffect(() => {
    if (format !== 'typing') return;
    if (typedState === 'wrong') nextBtnRef.current?.focus({ preventScroll: true });
    else if (typedState === 'idle') inputRef.current?.focus({ preventScroll: true });
  }, [format, typedState, index]);

  const choose = useCallback(
    (optionIndex: number) => {
      if (picked !== null || committed.current || !question) return;
      setPicked(optionIndex);
      const ok = optionIndex === question.correctIndex;
      playFeedback(ok ? 'correct' : 'wrong', sound);
      vibrate(ok ? 12 : [12, 40, 12], haptics);
      // Верный ответ сразу засчитываем и двигаемся дальше; при ошибке пользователь
      // сам читает правильный вариант и нажимает «Дальше» (или Enter).
      if (ok) commit('know', 700);
    },
    [picked, question, sound, haptics, commit],
  );

  const submitTyping = useCallback(() => {
    if (typedState !== 'idle' || committed.current) return;
    const res = checkTypedAnswer(typed, word, direction);
    setTypedState(res);
    const ok = res === 'correct' || res === 'close';
    playFeedback(ok ? 'correct' : 'wrong', sound);
    vibrate(ok ? 12 : [12, 40, 12], haptics);
    if (ok) commit('know', 850);
  }, [typedState, typed, word, direction, sound, haptics, commit]);

  const skipWrong = useCallback(() => {
    if (typedState === 'idle' || committed.current) return;
    commit('learn', 0);
  }, [typedState, commit]);

  // Клавиатура: цифры 1–4 в тесте, Enter — дальше после ответа.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const typing = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';
      if (e.key === 'Escape') {
        e.preventDefault();
        onExit();
        return;
      }
      if (e.key === 'z' || e.key === 'Z' || e.key === 'я' || e.key === 'Я') {
        if (typing) return;
        e.preventDefault();
        if (timer.current) window.clearTimeout(timer.current);
        onUndo();
        return;
      }
      if (format === 'typing') {
        if (e.key === 'Enter' && typedState === 'wrong') {
          e.preventDefault();
          skipWrong();
        }
        return;
      }
      if (e.key === 'Enter' && picked !== null) {
        e.preventDefault();
        if (timer.current) window.clearTimeout(timer.current);
        commit(picked === question?.correctIndex ? 'know' : 'learn', 0);
        return;
      }
      const n = Number(e.key);
      if (Number.isInteger(n) && n >= 1 && n <= (question?.options.length ?? 0)) {
        e.preventDefault();
        choose(n - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [format, picked, typedState, question, choose, skipWrong, commit, onUndo, onExit]);

  const promptWord = word.en;
  const isTyping = format === 'typing';
  const pickedCorrect = picked !== null && question !== null && picked === question.correctIndex;
  const typedOk = typedState === 'correct' || typedState === 'close';
  const showAnswer = format !== 'typing' && picked !== null;

  return (
    <div
      className={`exercise-stage exercise-stage--${format}`}
      style={{ '--hue': topic.hue } as CSSProperties}
      data-format={format}
      data-testid="exercise-stage"
    >
      <article className="exercise-card" aria-labelledby="exercise-title">
        <header className="exercise-top">
          <span className="card-tag">
            <i className="topic-dot" />
            {topic.ru}
          </span>
          <span className="exercise-top-right">
            <span className="card-level">{word.level}</span>
            <span className="exercise-kind">
              {format === 'choice' && 'Тест'}
              {format === 'typing' && 'Печать'}
              {format === 'listening' && 'Аудио'}
            </span>
          </span>
        </header>

        {format === 'listening' ? (
          <div className="exercise-listen">
            <button
              type="button"
              className="listen-btn"
              onClick={() => speak(word.en)}
              aria-label="Прослушать слово ещё раз"
              data-testid="listen-replay"
            >
              <IconSpeaker size={30} />
              <span className="listen-ripple" aria-hidden="true" />
              <span className="listen-ripple listen-ripple--2" aria-hidden="true" />
            </button>
            <span className="listen-caption">Нажми, чтобы повторить</span>
            <p className="exercise-instruction">
              {showAnswer ? (
                <>
                  <b lang="en">{word.en}</b> — <span lang="ru">{word.ru}</span>
                </>
              ) : (
                'Послушай слово и выбери перевод'
              )}
            </p>
            {!hasSpeech() && (
              <p className="exercise-note">Голос браузера недоступен — произнеси слово вслух по транскрипции /{word.ipa}/.</p>
            )}
            {hasSpeech() && !showAnswer &&
              (showIpa ? (
                <button
                  type="button"
                  className="exercise-transcript"
                  onClick={() => speak(word.en)}
                  data-testid="listen-hint"
                >
                  /{word.ipa}/ · ещё раз
                </button>
              ) : (
                <button
                  type="button"
                  className="exercise-hint-btn"
                  onClick={() => setShowIpa(true)}
                  data-testid="listen-hint"
                >
                  Подсказка — транскрипция
                </button>
              ))}
          </div>
        ) : (
          <>
            <h1 id="exercise-title" className="exercise-prompt" lang={direction === 'en-ru' ? 'en' : 'ru'}>
              {isTyping ? (direction === 'en-ru' ? promptWord : word.ru) : question?.prompt}
            </h1>
            {isTyping ? (
              <p className="exercise-ipa">
                {direction === 'en-ru' ? (
                  <>
                    /{word.ipa}/ <span className="exercise-pos">{POS_RU[word.pos]}</span>
                  </>
                ) : (
                  <span className="exercise-pos">{POS_RU[word.pos]}</span>
                )}
              </p>
            ) : (
              <p className="exercise-ipa">
                {direction === 'ru-en' ? (
                  <span className="exercise-pos">{POS_RU[word.pos]}</span>
                ) : (
                  <>
                    /{word.ipa}/ <span className="exercise-pos">{POS_RU[word.pos]}</span>
                  </>
                )}
              </p>
            )}
          </>
        )}

        {isTyping ? (
          <form
            className="typing-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (typedState === 'wrong') skipWrong();
              else if (typedState === 'idle') submitTyping();
            }}
          >
            {cloze && typedState === 'idle' && (
              <p className="typing-clue">
                <IconBulb size={15} />
                <span lang="en">{cloze}</span>
              </p>
            )}
            <div className="typing-row">
              <input
                ref={inputRef}
                type="text"
                className={`typing-input${typedState === 'wrong' ? ' is-wrong' : ''}${typedOk ? ' is-correct' : ''}`}
                value={typed}
                onChange={(e) => {
                  if (typedState === 'idle') setTyped(e.target.value);
                }}
                readOnly={typedState !== 'idle'}
                placeholder={direction === 'en-ru' ? 'Перевод на русском…' : 'Слово по-английски…'}
                aria-label={direction === 'en-ru' ? 'Введи перевод' : 'Введи слово по-английски'}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                lang={direction === 'en-ru' ? 'ru' : 'en'}
                data-testid="typing-input"
              />
              {typedState === 'idle' && (
                <button
                  type="submit"
                  className="btn btn-primary typing-submit"
                  disabled={typed.trim().length === 0}
                  data-testid="typing-submit"
                >
                  Проверить
                </button>
              )}
            </div>

            {typedState !== 'idle' && (
              <div
                className={`typing-feedback${typedOk ? ' is-correct' : ' is-wrong'}`}
                role="status"
                aria-live="polite"
                data-testid="typing-feedback"
              >
                {typedState === 'correct' && (
                  <>
                    <IconCheck size={18} /> Верно!
                  </>
                )}
                {typedState === 'close' && (
                  <>
                    <IconCheck size={18} /> Почти — опечатка. Правильно: <b>{direction === 'en-ru' ? word.ru : word.en}</b>
                  </>
                )}
                {typedState === 'wrong' && (
                  <>
                    <IconX size={18} /> Правильный ответ: <b>{direction === 'en-ru' ? word.ru : word.en}</b>
                    {word.altRu && word.altRu.length > 0 && direction === 'en-ru' && (
                      <span className="typing-feedback-alt"> · ещё: {word.altRu.join(', ')}</span>
                    )}
                  </>
                )}
              </div>
            )}

            {typedState === 'wrong' && (
              <button
                type="button"
                ref={nextBtnRef}
                className="btn btn-primary typing-next"
                onClick={skipWrong}
                data-testid="typing-next"
              >
                Дальше <IconArrowRight size={18} />
              </button>
            )}
          </form>
        ) : question ? (
          <ul className="choice-list" data-testid="choice-options" aria-label="Варианты перевода">
            {question.options.map((opt, i) => {
              const isPicked = picked === i;
              const isCorrect = i === question.correctIndex;
              let cls = 'choice-option';
              if (showAnswer) {
                if (isCorrect) cls += ' is-correct';
                else if (isPicked) cls += ' is-wrong';
                else cls += ' is-dim';
              }
              return (
                <li key={`${opt}-${i}`}>
                  <button
                    type="button"
                    className={cls}
                    onClick={() => choose(i)}
                    disabled={picked !== null}
                    data-testid="choice-option"
                    aria-label={`${i + 1}. ${opt}`}
                  >
                    <span className="choice-key" aria-hidden="true">
                      {showAnswer ? isCorrect ? <IconCheck size={16} /> : isPicked ? <IconX size={16} /> : i + 1 : i + 1}
                    </span>
                    <span className="choice-text" lang={direction === 'en-ru' ? 'ru' : 'en'}>
                      {opt}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </article>

      {showAnswer && pickedCorrect && (
        <div className="exercise-result exercise-result--good" role="status" aria-live="polite">
          <IconCheck size={18} /> Верно
          {word.exampleEn && format !== 'listening' && (
            <span className="exercise-result-example" lang="en">
              {word.exampleEn}
            </span>
          )}
        </div>
      )}
      {showAnswer && picked !== null && !pickedCorrect && (
        <>
          <div className="exercise-result exercise-result--bad" role="status" aria-live="polite">
            <IconRepeat size={17} /> Запомним: <b>{question?.answer}</b>
            {word.exampleEn && (
              <span className="exercise-result-example" lang="en">
                {word.exampleEn}
              </span>
            )}
          </div>
          <button
            type="button"
            className="exercise-continue btn btn-soft"
            onClick={() => {
              if (timer.current) window.clearTimeout(timer.current);
              commit('learn', 0);
            }}
            data-testid="exercise-continue"
          >
            Дальше <IconArrowRight size={17} />
          </button>
        </>
      )}

      <p className="kbd-hint exercise-kbd" aria-hidden="true">
        {format === 'typing' ? (
          <>
            <kbd>Enter</kbd> проверить <span>·</span>
          </>
        ) : (
          <>
            <kbd>1</kbd>–<kbd>{question?.options.length ?? 4}</kbd> выбрать <span>·</span>
          </>
        )}
        <kbd>Z</kbd> вернуть
      </p>
    </div>
  );
}

/** Детерминированный ГПСЧ для стабильных вариантов ответа на одной и той же карточке. */
function hash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
