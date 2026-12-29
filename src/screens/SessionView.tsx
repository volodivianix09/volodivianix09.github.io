import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import type { CardMode, SwipeDir, Word } from '../types';
import { TOPIC_BY_ID } from '../data/topics';
import { getWord } from '../data';
import type { ActiveSession } from '../hooks/useStudySession';
import { SwipeCard, type SwipeCardApi } from '../components/SwipeCard';
import { ExerciseStage, type ExerciseFormat } from '../components/ExerciseStage';
import { IconArrowLeft, IconArrowRight, IconFlip, IconUndo, IconX } from '../components/Icons';

interface SessionViewProps {
  session: ActiveSession;
  word: Word;
  cardMode: CardMode;
  /** Подсказки внизу карточки — только в первом уроке. */
  showHints: boolean;
  autoSpeak: boolean;
  haptics: boolean;
  sound: boolean;
  onSwipe: (dir: SwipeDir, wordId?: string) => void;
  onUndo: () => void;
  onExit: () => void;
}

function GhostCard({ word, depth }: { word: Word; depth: number }) {
  const topic = TOPIC_BY_ID[word.topic];
  return (
    <div className={`deck-ghost depth-${depth}`} style={{ '--hue': topic.hue } as CSSProperties} aria-hidden="true">
      <div className="ghost-aura" />
      <span className="ghost-watermark">{word.en.trim().charAt(0).toUpperCase()}</span>
      <div className="ghost-top">
        <span className="card-tag">
          <i className="topic-dot" />
          {topic.ru}
        </span>
        <span className="card-level">{word.level}</span>
      </div>
    </div>
  );
}

export function SessionView({
  session,
  word,
  cardMode,
  showHints,
  autoSpeak,
  haptics,
  sound,
  onSwipe,
  onUndo,
  onExit,
}: SessionViewProps) {
  const apiRef = useRef<SwipeCardApi>(null);
  const isQuiz = cardMode === 'quiz';
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [notice, setNotice] = useState<{ id: number; text: string } | null>(null);
  const noticeTimer = useRef<number | null>(null);
  const [flying, setFlying] = useState(false);

  // Формат текущего задания: в режиме «микс» форматы чередуются по кругу.
  const MIX_CYCLE: readonly ("cards" | ExerciseFormat)[] = ['cards', 'choice', 'typing', 'listening'];
  const doneForFormat = session.results.length;
  const activeFormat: "cards" | ExerciseFormat =
    session.format === 'mixed' ? MIX_CYCLE[doneForFormat % MIX_CYCLE.length] : session.format;
  const isCards = activeFormat === 'cards';

  // Итоговое число свайпов растёт на каждый «Повторю»: карточка возвращается в очередь,
  // поэтому прогресс остаётся честным и никогда не превышает 100%.
  const done = session.results.length;
  const total = done + session.queue.length;
  const ratio = total > 0 ? done / total : 0;
  const lastResult = done > 0 ? session.results[done - 1] : null;
  const nextWords = session.queue
    .slice(1, 3)
    .map((id) => getWord(id))
    .filter((w): w is Word => Boolean(w));

  const showNotice = useCallback((text: string) => {
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    setNotice({ id: Date.now(), text });
    noticeTimer.current = window.setTimeout(() => setNotice(null), 2600);
  }, []);

  const handleCardSwipe = useCallback(
    (dir: SwipeDir, swipedWord: Word) => {
      if (dir === 'learn') {
        showNotice(`Вернём позже: ${swipedWord.en} — ${swipedWord.ru}`);
      } else {
        setNotice(null);
      }
      onSwipe(dir, swipedWord.id);
    },
    [onSwipe, showNotice],
  );

  const handleUndo = useCallback(() => {
    if (flying) return;
    onUndo();
  }, [flying, onUndo]);

  // Новая карточка наверху — полёт завершён, отмену снова можно использовать.
  useEffect(() => {
    setFlying(false);
  }, [done, word.id]);

  // Переводим фокус на заголовок подхода при старте (и после отмены, когда карточка меняется).
  useEffect(() => {
    // В режиме «Печать» фокус сразу уходит в поле ввода (см. ExerciseStage),
    // поэтому заголовок его не перехватывает.
    if (activeFormat === 'typing') return;
    titleRef.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isCards) return;
    const onKey = (e: KeyboardEvent) => {
      if (flying) {
        if (e.key === 'Escape') onExit();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        apiRef.current?.swipe('know');
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        apiRef.current?.swipe('learn');
      } else if (e.key === ' ' || e.key === 'Enter') {
        if (!isQuiz) return;
        if (target && target.closest('button')) return;
        e.preventDefault();
        apiRef.current?.flip();
      } else if (e.key === 'z' || e.key === 'Z' || e.key === 'я' || e.key === 'Я') {
        e.preventDefault();
        handleUndo();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onExit();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flying, handleUndo, isCards, isQuiz, onExit]);

  useEffect(
    () => () => {
      if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    },
    [],
  );

  return (
    <section className="session screen-enter" aria-label="Подход: изучение слов">
      <h1 ref={titleRef} className="sr-only" tabIndex={-1}>
        Подход: карточка {Math.min(done + 1, total)} из {total}
      </h1>
      <p className="sr-only">
        {isCards
          ? `Управление: стрелка вправо — знаю, стрелка влево — повторить,${isQuiz ? ' пробел — перевернуть карточку,' : ''} Z — вернуть последнюю карточку, Escape — выйти.`
          : 'Управление: выбери ответ или введи его, Z — вернуть последнюю карточку, Escape — выйти.'}
      </p>
      <p className="sr-only" role="status" aria-live="polite">
        {flying
          ? ''
          : !isCards
            ? `Задание ${Math.min(done + 1, total)} из ${total}.`
            : isQuiz
              ? `Карточка ${Math.min(done + 1, total)} из ${total}: ${session.direction === 'en-ru' ? word.en : word.ru}.`
              : `Карточка ${Math.min(done + 1, total)} из ${total}: ${word.en} — ${word.ru}.`}
      </p>
      <header className="session-head">
        <button type="button" className="icon-btn session-close" onClick={onExit} aria-label="Выйти из подхода">
          <IconX size={22} />
        </button>
        <div className="session-progress">
          <div
            className="session-bar"
            role="progressbar"
            aria-label="Пройдено карточек"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={done}
          >
            <span className="session-bar-fill" style={{ transform: `scaleX(${ratio})` }} />
          </div>
          <span className="session-count num" data-testid="session-count">
            {Math.min(done + 1, total)} / {total}
          </span>
        </div>
        <button
          type="button"
          className="icon-btn session-undo"
          onClick={handleUndo}
          disabled={done === 0 || flying}
          aria-label="Вернуть последнюю карточку"
          title="Вернуть карточку (Z)"
        >
          <IconUndo size={21} />
        </button>
      </header>

      <div className="stage">
        {isCards ? (
        <div className="deck">
          {[...nextWords].reverse().map((w, revIdx) => {
            const originalIdx = nextWords.length - 1 - revIdx;
            return <GhostCard key={`${w.id}-${originalIdx}`} word={w} depth={originalIdx + 1} />;
          })}
          <div className="card-slot" key={`${word.id}-${done}`}>
            <SwipeCard
              ref={apiRef}
              word={word}
              direction={session.direction}
              mode={cardMode}
              showHints={showHints}
              autoSpeak={autoSpeak}
              haptics={haptics}
              onSwipe={handleCardSwipe}
              onFlyStart={() => setFlying(true)}
            />
          </div>
        </div>
        ) : (
          <ExerciseStage
            key={`${word.id}-${done}`}
            word={word}
            pool={session.pool}
            direction={session.direction}
            format={activeFormat}
            sound={sound}
            haptics={haptics}
            index={done}
            onSwipe={onSwipe}
            onUndo={onUndo}
            onExit={onExit}
          />
        )}

        {lastResult && (
          <span key={done} className={`xp-pop${lastResult.dir === 'learn' ? ' xp-pop--learn' : ''}`} aria-hidden="true">
            +{lastResult.xp} XP
          </span>
        )}

        {notice && (
          <div key={notice.id} className="card-notice" role="status" aria-live="polite">
            {notice.text}
          </div>
        )}
      </div>

      {isCards && (
      <div className="actions" role="group" aria-label="Действия с карточкой">
        <button
          type="button"
          className="act act--learn"
          onClick={() => apiRef.current?.swipe('learn')}
          aria-label="Не знаю — повторить позже"
          data-testid="btn-learn"
        >
          <span className="act-circle">
            <IconArrowLeft size={25} />
          </span>
          <span className="act-label">Повторить</span>
        </button>
        {isQuiz && (
          <button
            type="button"
            className="act act--flip"
            onClick={() => apiRef.current?.flip()}
            aria-label="Перевернуть карточку и показать перевод"
            data-testid="btn-flip"
          >
            <span className="act-circle">
              <IconFlip size={26} />
            </span>
            <span className="act-label">Перевод</span>
          </button>
        )}
        <button
          type="button"
          className="act act--know"
          onClick={() => apiRef.current?.swipe('know')}
          aria-label="Знаю — показать реже"
          data-testid="btn-know"
        >
          <span className="act-circle">
            <IconArrowRight size={25} />
          </span>
          <span className="act-label">Знаю</span>
        </button>
      </div>
      )}

      {isCards && (
      <p className="kbd-hint" aria-hidden="true">
        <kbd>←</kbd> повторить <span>·</span>
        {isQuiz && (
          <>
            <kbd>Пробел</kbd> перевод <span>·</span>
          </>
        )}
        <kbd>→</kbd> знаю <span>·</span> <kbd>Z</kbd> вернуть
      </p>
      )}
    </section>
  );
}
