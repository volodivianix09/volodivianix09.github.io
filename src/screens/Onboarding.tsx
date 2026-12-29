import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { CardMode, Direction, SessionFormat, TopicId } from '../types';
import { Brand } from '../components/Brand';
import { TopicPicker, selectedTopicsLabel } from '../components/TopicPicker';
import {
  IconArrowLeft,
  IconArrowRight,
  IconBook,
  IconCards,
  IconSparkle,
  IconSpeaker,
} from '../components/Icons';

interface OnboardingProps {
  initialDirection: Direction;
  initialGoal: number;
  initialTopics: TopicId[];
  initialCardMode: CardMode;
  initialFormat: SessionFormat;
  onComplete: (
    direction: Direction,
    dailyGoal: number,
    topics: TopicId[],
    cardMode: CardMode,
    format: SessionFormat,
  ) => void;
}

const GOALS = [10, 20, 30, 50] as const;
const TOTAL_STEPS = 3;
const FORMATS: { id: SessionFormat; label: string; hint: string }[] = [
  { id: 'cards', label: 'Карточки', hint: 'Свайпы: вправо — знаю, влево — повторить. Можно показывать перевод сразу или скрыть его до нажатия.' },
  { id: 'choice', label: 'Тест', hint: 'Четыре варианта перевода — быстрая проверка понимания.' },
  { id: 'typing', label: 'Печать', hint: 'Напиши перевод по памяти — сильнее всего закрепляет слова.' },
  { id: 'listening', label: 'Аудио', hint: 'Услышь слово и выбери перевод — тренировка понимания на слух.' },
  { id: 'mixed', label: 'Микс', hint: 'Карточки, тест, печать и аудио чередуются внутри подхода.' },
];

const SAMPLES: { en: string; ru: string; ipa: string; hue: number }[] = [
  { en: 'wanderlust', ru: 'жажда странствий', ipa: 'ˈwɒndəlʌst', hue: 150 },
  { en: 'serendipity', ru: 'счастливая случайность', ipa: 'ˌserənˈdɪpəti', hue: 300 },
  { en: 'resilient', ru: 'устойчивый, стойкий', ipa: 'rɪˈzɪliənt', hue: 30 },
];

export function Onboarding({
  initialDirection,
  initialGoal,
  initialTopics,
  initialCardMode,
  initialFormat,
  onComplete,
}: OnboardingProps) {
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState<Direction>(initialDirection);
  const [goal, setGoal] = useState<number>(GOALS.includes(initialGoal as (typeof GOALS)[number]) ? initialGoal : 20);
  const [topics, setTopics] = useState<TopicId[]>(initialTopics);
  const [cardMode, setCardMode] = useState<CardMode>(initialCardMode);
  const [format, setFormat] = useState<SessionFormat>(initialFormat);
  const showCardMode = format === 'cards' || format === 'mixed';
  const formatHint = FORMATS.find((f) => f.id === format)?.hint ?? '';
  const cardRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  // Модалка: ловушка фокуса внутри карточки; Tab не выходит наружу.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const card = cardRef.current;
      if (!card) return;
      const items = Array.from(
        card.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      const inside = active ? items.includes(active) : false;
      if (e.shiftKey) {
        if (!inside || active === first) {
          e.preventDefault();
          last.focus();
        }
      } else if (!inside || active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, []);

  // На каждом шаге фокус — на заголовке; карточка прокручивается наверх.
  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    cardRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, [step]);

  const goNext = () => setStep((s) => Math.min(TOTAL_STEPS - 1, s + 1));
  const goBack = () => setStep((s) => Math.max(0, s - 1));
  const finish = () => onComplete(direction, goal, topics, cardMode, format);

  return (
    <div className="onboarding" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
      <div className="onboarding-card card-panel" ref={cardRef} data-step={step}>
        <div className="onboarding-top">
          <div className="onboarding-brand">
            <Brand />
          </div>
          <div className="onboarding-progress" aria-label={`Шаг ${step + 1} из ${TOTAL_STEPS}`}>
            {Array.from({ length: TOTAL_STEPS }).map((_, i) => (
              <i key={i} className={i === step ? 'is-active' : i < step ? 'is-done' : ''} />
            ))}
            <span className="onboarding-step-num num">
              {step + 1}/{TOTAL_STEPS}
            </span>
          </div>
        </div>

        <div className="onboarding-body" key={step}>
          {step === 0 && (
            <>
              <h1 id="onboarding-title" className="onboarding-title" tabIndex={-1} ref={titleRef}>
                Учи слова свайпами
              </h1>
              <p className="onboarding-lead">
                Короткие подходы по 2–5 минут. Lexi напоминает слово ровно тогда, когда ты вот-вот его забудешь —
                и оно остаётся.
              </p>

              <div className="onboarding-deck" aria-hidden="true">
                {SAMPLES.map((s, i) => (
                  <div
                    key={s.en}
                    className={`onboarding-sample onboarding-sample--${i + 1}`}
                    style={{ '--hue': s.hue } as CSSProperties}
                  >
                    <div className="onboarding-sample-top">
                      <span className="card-tag">
                        <i className="topic-dot" />
                        {['Путешествия', 'Базовое', 'Характер'][i]}
                      </span>
                      <span className="card-level">{['B2', 'C1', 'B1'][i]}</span>
                    </div>
                    <p className="onboarding-sample-word" lang="en">
                      {s.en}
                    </p>
                    <p className="onboarding-sample-ipa">/{s.ipa}/</p>
                    {i === 0 && (
                      <>
                        <p className="onboarding-sample-ru" lang="ru">
                          {s.ru}
                        </p>
                        <span className="onboarding-sample-stamp">знаю</span>
                      </>
                    )}
                  </div>
                ))}
              </div>

              <ul className="onboarding-features">
                <li>
                  <span className="onboarding-feature-icon onboarding-feature-icon--a">
                    <IconCards size={18} />
                  </span>
                  <span>
                    <b>Четыре формата.</b> Карточки, выбор перевода, печать и аудирование — или микс.
                  </span>
                </li>
                <li>
                  <span className="onboarding-feature-icon onboarding-feature-icon--b">
                    <IconBook size={18} />
                  </span>
                  <span>
                    <b>12 тем, 5 040 слов</b> от A1 до C1. Учи только то, что нужно именно тебе.
                  </span>
                </li>
                <li>
                  <span className="onboarding-feature-icon onboarding-feature-icon--c">
                    <IconSparkle size={18} />
                  </span>
                  <span>
                    <b>Умное повторение.</b> Слова возвращаются перед тем, как забыться, — без зубрёжки.
                  </span>
                </li>
              </ul>

              <div className="onboarding-actions">
                <button
                  type="button"
                  className="btn btn-primary onboarding-next"
                  onClick={goNext}
                  data-testid="onboarding-next"
                >
                  Настроить под себя
                  <IconArrowRight size={18} />
                </button>
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <p className="onboarding-eyebrow">Шаг 2 · Темы</p>
              <h1 id="onboarding-title" className="onboarding-title onboarding-title--sm" tabIndex={-1} ref={titleRef}>
                Что будешь учить?
              </h1>
              <p className="onboarding-lead">
                Отметь одну или несколько тем. Сейчас выбрано:{' '}
                <b className="onboarding-label-hint">{selectedTopicsLabel(topics)}</b>.
              </p>

              <div className="onboarding-field">
                <span className="onboarding-label" id="ob-topics">
                  Темы для изучения
                </span>
                <TopicPicker selected={topics} onChange={setTopics} wrap ariaLabel="Темы для изучения" />
              </div>

              <div className="onboarding-actions onboarding-actions--split">
                <button type="button" className="btn btn-ghost" onClick={goBack} data-testid="onboarding-back">
                  <IconArrowLeft size={17} />
                  Назад
                </button>
                <button
                  type="button"
                  className="btn btn-primary onboarding-next"
                  onClick={goNext}
                  data-testid="onboarding-next"
                >
                  Далее
                  <IconArrowRight size={18} />
                </button>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <p className="onboarding-eyebrow">Шаг 3 · Ритм</p>
              <h1 id="onboarding-title" className="onboarding-title onboarding-title--sm" tabIndex={-1} ref={titleRef}>
                Подстрой под себя
              </h1>
              <p className="onboarding-lead">Это можно поменять в любой момент в настройках.</p>

              <div className="onboarding-field">
                <span className="onboarding-label" id="ob-dir">
                  Направление
                </span>
                <div className="seg seg--wide seg--stack" role="group" aria-labelledby="ob-dir">
                  <button
                    type="button"
                    className={`seg-btn${direction === 'en-ru' ? ' is-active' : ''}`}
                    aria-pressed={direction === 'en-ru'}
                    onClick={() => setDirection('en-ru')}
                  >
                    <span>EN → RU</span>
                    <span className="seg-sub">вижу английский</span>
                  </button>
                  <button
                    type="button"
                    className={`seg-btn${direction === 'ru-en' ? ' is-active' : ''}`}
                    aria-pressed={direction === 'ru-en'}
                    onClick={() => setDirection('ru-en')}
                  >
                    <span>RU → EN</span>
                    <span className="seg-sub">вижу русский</span>
                  </button>
                </div>
              </div>

              <div className="onboarding-field">
                <span className="onboarding-label" id="ob-format">
                  Как проверять слова?
                </span>
                <div className="seg seg--wide seg--compact format-seg" role="group" aria-labelledby="ob-format">
                  {FORMATS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className={`seg-btn${format === f.id ? ' is-active' : ''}`}
                      aria-pressed={format === f.id}
                      data-testid={`onboarding-format-${f.id}`}
                      onClick={() => setFormat(f.id)}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <p className="onboarding-tip">{formatHint}</p>
              </div>

              {showCardMode && (
                <div className="onboarding-field">
                  <span className="onboarding-label" id="ob-cardmode">
                    Карточки
                  </span>
                  <div className="seg seg--wide seg--stack" role="group" aria-labelledby="ob-cardmode">
                    <button
                      type="button"
                      className={`seg-btn${cardMode === 'visible' ? ' is-active' : ''}`}
                      aria-pressed={cardMode === 'visible'}
                      data-testid="onboarding-cardmode-visible"
                      onClick={() => setCardMode('visible')}
                    >
                      <span>С переводом сразу</span>
                      <span className="seg-sub">слово, перевод и пример</span>
                    </button>
                    <button
                      type="button"
                      className={`seg-btn${cardMode === 'quiz' ? ' is-active' : ''}`}
                      aria-pressed={cardMode === 'quiz'}
                      data-testid="onboarding-cardmode-quiz"
                      onClick={() => setCardMode('quiz')}
                    >
                      <span>Без перевода</span>
                      <span className="seg-sub">сначала вспомни</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="onboarding-field">
                <span className="onboarding-label" id="ob-goal">
                  Дневная цель
                </span>
                <div className="seg seg--wide" role="group" aria-labelledby="ob-goal">
                  {GOALS.map((g) => (
                    <button
                      key={g}
                      type="button"
                      className={`seg-btn${goal === g ? ' is-active' : ''}`}
                      aria-pressed={goal === g}
                      onClick={() => setGoal(g)}
                    >
                      {g} слов
                    </button>
                  ))}
                </div>
                <p className="onboarding-tip">
                  <IconSpeaker size={14} /> {goal} слов в день — это примерно {Math.max(1, Math.round(goal * 0.2))} минут.
                </p>
              </div>

              <div className="onboarding-actions onboarding-actions--split">
                <button type="button" className="btn btn-ghost" onClick={goBack} data-testid="onboarding-back">
                  <IconArrowLeft size={17} />
                  Назад
                </button>
                <button
                  type="button"
                  className="btn btn-primary onboarding-next onboarding-start"
                  onClick={finish}
                  data-testid="onboarding-start"
                >
                  Начать учить
                  <IconArrowRight size={18} />
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
