import { useEffect, useRef, useState } from 'react';
import type { CardMode, Direction, TopicId } from '../types';
import { Brand } from '../components/Brand';
import { TopicPicker, selectedTopicsLabel } from '../components/TopicPicker';
import { IconArrowLeft, IconArrowRight, IconFlip, IconSparkle } from '../components/Icons';

interface OnboardingProps {
  initialDirection: Direction;
  initialGoal: number;
  initialTopics: TopicId[];
  initialCardMode: CardMode;
  onComplete: (direction: Direction, dailyGoal: number, topics: TopicId[], cardMode: CardMode) => void;
}

const GOALS = [10, 20, 30, 50] as const;

export function Onboarding({
  initialDirection,
  initialGoal,
  initialTopics,
  initialCardMode,
  onComplete,
}: OnboardingProps) {
  const [direction, setDirection] = useState<Direction>(initialDirection);
  const [goal, setGoal] = useState<number>(GOALS.includes(initialGoal as (typeof GOALS)[number]) ? initialGoal : 20);
  const [topics, setTopics] = useState<TopicId[]>(initialTopics);
  const [cardMode, setCardMode] = useState<CardMode>(initialCardMode);
  const cardRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  // Модалка: фокус на заголовке, Tab не выходит за пределы карточки.
  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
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

  return (
    <div className="onboarding" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
      <div className="onboarding-card card-panel" ref={cardRef}>
        <div className="onboarding-brand">
          <Brand />
        </div>

        <h1 id="onboarding-title" className="onboarding-title" tabIndex={-1} ref={titleRef}>
          Учи слова свайпами
        </h1>
        <p className="onboarding-lead">
          Короткие подходы по 2–5 минут. Без зубрёжки: Lexi сам напоминает слово, когда ты вот-вот его забудешь.
        </p>

        <ul className="onboarding-steps">
          <li className="onboarding-step">
            <span className="onboarding-step-icon onboarding-step-icon--know">
              <IconArrowRight size={19} />
            </span>
            <span>
              <b>Вправо — знаю.</b> Влево — ещё не знаю: слово вернётся в этом же подходе.
            </span>
          </li>
          <li className="onboarding-step">
            <span className="onboarding-step-icon onboarding-step-icon--flip">
              <IconFlip size={19} />
            </span>
            <span>
              <b>Перевод сразу или по нажатию</b> — выбери режим карточек ниже: с переводом или без.
            </span>
          </li>
          <li className="onboarding-step">
            <span className="onboarding-step-icon onboarding-step-icon--spark">
              <IconSparkle size={19} />
            </span>
            <span>
              <b>12 тем, больше 5000 слов</b> — от A1 до C1. Учи только то, что нужно тебе.
            </span>
          </li>
        </ul>

        <div className="onboarding-field">
          <div className="onboarding-label-row">
            <span className="onboarding-label" id="ob-topics">
              Какие темы учить?
            </span>
            <span className="onboarding-label-hint">{selectedTopicsLabel(topics)}</span>
          </div>
          <TopicPicker selected={topics} onChange={setTopics} wrap ariaLabel="Темы для изучения" />
          <p className="onboarding-tip">
            Отметь нужные темы галочками. Нажми на одну тему, чтобы учить только её, или добавляй несколько. Потом
            можно изменить в настройках.
          </p>
        </div>

        <div className="onboarding-field">
          <span className="onboarding-label" id="ob-dir">
            С чего начнём?
          </span>
          <div className="seg seg--wide seg--stack" role="group" aria-labelledby="ob-dir">
            <button
              type="button"
              className={`seg-btn${direction === 'en-ru' ? ' is-active' : ''}`}
              aria-pressed={direction === 'en-ru'}
              onClick={() => setDirection('en-ru')}
            >
              <span>EN → RU</span>
              <span className="seg-sub">с английского</span>
            </button>
            <button
              type="button"
              className={`seg-btn${direction === 'ru-en' ? ' is-active' : ''}`}
              aria-pressed={direction === 'ru-en'}
              onClick={() => setDirection('ru-en')}
            >
              <span>RU → EN</span>
              <span className="seg-sub">с русского</span>
            </button>
          </div>
        </div>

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
        </div>

        <button
          type="button"
          className="btn btn-primary onboarding-start"
          onClick={() => onComplete(direction, goal, topics, cardMode)}
          data-testid="onboarding-start"
        >
          Начать учить
          <IconArrowLeft size={18} style={{ transform: 'scaleX(-1)' }} />
        </button>
      </div>
    </div>
  );
}
