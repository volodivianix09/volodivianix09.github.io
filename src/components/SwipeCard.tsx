import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { Direction, SwipeDir, Word } from '../types';
import { POS_RU, TOPIC_BY_ID } from '../data/topics';
import { speak } from '../lib/speech';
import { IconBulb, IconFlip, IconSpeaker, IconSpeakerOff } from './Icons';

export interface SwipeCardApi {
  swipe(dir: SwipeDir): void;
  flip(): void;
  isFlipped(): boolean;
}

interface SwipeCardProps {
  word: Word;
  direction: Direction;
  autoSpeak: boolean;
  haptics: boolean;
  onSwipe(dir: SwipeDir, word: Word): void;
  /** Карточка начала улетать — на это время блокируем отмену. */
  onFlyStart?(): void;
  onFlipChange?(flipped: boolean): void;
}

const THRESHOLD = 88;
const VELOCITY = 0.45;

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function tapFeedback(ms: number) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* вибрация недоступна */
  }
}

function wordSizeClass(text: string): string {
  if (text.length > 17) return ' card-word--xs';
  if (text.length > 11) return ' card-word--s';
  return '';
}

export const SwipeCard = forwardRef<SwipeCardApi, SwipeCardProps>(function SwipeCard(
  { word, direction, autoSpeak, haptics, onSwipe, onFlyStart, onFlipChange },
  ref,
) {
  const topic = TOPIC_BY_ID[word.topic];
  const cardRef = useRef<HTMLDivElement>(null);
  const knowStampRef = useRef<HTMLSpanElement>(null);
  const learnStampRef = useRef<HTMLSpanElement>(null);
  const flyingRef = useRef(false);
  const flippedRef = useRef(false);
  const [flipped, setFlipped] = useState(false);
  const onSwipeRef = useRef(onSwipe);
  onSwipeRef.current = onSwipe;
  const onFlipChangeRef = useRef(onFlipChange);
  onFlipChangeRef.current = onFlipChange;
  const onFlyStartRef = useRef(onFlyStart);
  onFlyStartRef.current = onFlyStart;
  /** Отменяет незавершённый полёт при размонтировании карточки. */
  const flightCleanupRef = useRef<(() => void) | null>(null);
  const drag = useRef({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    startT: 0,
    lastX: 0,
    lastT: 0,
    vx: 0,
    dx: 0,
    dy: 0,
    moved: false,
  });

  const isEnFirst = direction === 'en-ru';
  const promptWord = isEnFirst ? word.en : word.ru;

  useEffect(
    () => () => {
      flightCleanupRef.current?.();
    },
    [],
  );

  // Автопроизношение: английское слово озвучивается при показе (EN→RU)
  // или в момент переворота, когда открывается ответ (RU→EN).
  useEffect(() => {
    if (!autoSpeak) return;
    if (direction === 'en-ru') {
      const t = window.setTimeout(() => speak(word.en), 240);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [autoSpeak, direction, word.en]);

  const setStamps = useCallback((know: number, learn: number, animate = false) => {
    for (const [el, value] of [
      [knowStampRef.current, know],
      [learnStampRef.current, learn],
    ] as const) {
      if (!el) continue;
      el.style.transition = animate ? 'opacity 180ms ease' : 'none';
      el.style.opacity = String(value);
      const dirSign = el === knowStampRef.current ? 1 : -1;
      el.style.transform = `rotate(${dirSign * 10}deg) scale(${0.86 + 0.14 * value})`;
    }
  }, []);

  const resetDragStyle = useCallback((animated: boolean) => {
    const el = cardRef.current;
    if (!el) return;
    el.style.transition = animated && !prefersReducedMotion() ? 'transform 460ms cubic-bezier(.2,1.35,.4,1)' : 'none';
    el.style.transform = '';
    setStamps(0, 0, true);
  }, [setStamps]);

  const toggleFlip = useCallback(() => {
    if (flyingRef.current) return;
    const next = !flippedRef.current;
    flippedRef.current = next;
    setFlipped(next);
    onFlipChangeRef.current?.(next);
    if (haptics) tapFeedback(6);
    if (next && direction === 'ru-en' && autoSpeak) speak(word.en);
  }, [autoSpeak, direction, haptics, word.en]);

  const commit = useCallback(
    (dir: SwipeDir, dy: number) => {
      if (flyingRef.current) return;
      flyingRef.current = true;
      const swipeWord = word;
      if (haptics) tapFeedback(dir === 'know' ? 8 : 14);
      onFlyStartRef.current?.();

      const finish = () => {
        onSwipeRef.current(dir, swipeWord);
      };

      const el = cardRef.current;
      if (!el || prefersReducedMotion()) {
        setStamps(dir === 'know' ? 1 : 0, dir === 'learn' ? 1 : 0, false);
        finish();
        return;
      }

      const sign = dir === 'know' ? 1 : -1;
      const flightX = sign * (window.innerWidth * 0.8 + el.offsetWidth * 0.6);
      const flightRot = sign * 26;
      setStamps(dir === 'know' ? 1 : 0, dir === 'learn' ? 1 : 0, true);
      el.style.transition = 'transform 300ms cubic-bezier(.32,.62,.24,1)';
      // Принудительный пересчёт стилей, чтобы переход стартовал с текущей точки перетаскивания.
      void el.offsetWidth;
      el.style.transform = `translate3d(${flightX}px, ${dy * 0.35 + (dir === 'know' ? -36 : -24)}px, 0) rotate(${flightRot}deg)`;

      let done = false;
      let timer = 0;
      function onEnd(ev: TransitionEvent) {
        if (ev.target !== el || ev.propertyName !== 'transform') return;
        finishFlight();
      }
      const finishFlight = () => {
        if (done) return;
        done = true;
        el?.removeEventListener('transitionend', onEnd);
        window.clearTimeout(timer);
        flightCleanupRef.current = null;
        finish();
      };
      flightCleanupRef.current = () => {
        done = true;
        el.removeEventListener('transitionend', onEnd);
        window.clearTimeout(timer);
        flightCleanupRef.current = null;
      };
      el.addEventListener('transitionend', onEnd);
      timer = window.setTimeout(finishFlight, 360);
    },
    [haptics, setStamps, word],
  );

  useImperativeHandle(
    ref,
    () => ({
      swipe: (dir: SwipeDir) => commit(dir, 0),
      flip: toggleFlip,
      isFlipped: () => flippedRef.current,
    }),
    [commit, toggleFlip],
  );

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (flyingRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    const d = drag.current;
    // Второй палец во время активного перетаскивания игнорируется.
    if (d.active) return;
    if (e.isPrimary === false) return;
    d.active = true;
    d.pointerId = e.pointerId;
    d.startX = e.clientX;
    d.startY = e.clientY;
    d.startT = performance.now();
    d.lastX = e.clientX;
    d.lastT = d.startT;
    d.vx = 0;
    d.dx = 0;
    d.dy = 0;
    d.moved = false;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* синтетические события могут не поддерживать захват */
    }
    const el = cardRef.current;
    if (el) el.style.transition = 'none';
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d.active || e.pointerId !== d.pointerId) return;
    const el = cardRef.current;
    if (!el) return;
    const now = performance.now();
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) d.moved = true;
    const dt = Math.max(1, now - d.lastT);
    const instV = (e.clientX - d.lastX) / dt;
    d.vx = d.vx * 0.4 + instV * 0.6;
    d.lastX = e.clientX;
    d.lastT = now;
    d.dx = dx;
    d.dy = dy;
    const rot = Math.max(-16, Math.min(16, dx * 0.06));
    el.style.transform = `translate3d(${dx}px, ${dy * 0.32}px, 0) rotate(${rot}deg)`;
    const k = Math.min(1, Math.abs(dx) / THRESHOLD);
    setStamps(dx > 0 ? k : 0, dx < 0 ? k : 0, false);
  };

  const endDrag = (e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const d = drag.current;
    if (!d.active || e.pointerId !== d.pointerId) return;
    d.active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* игнорируем */
    }
    if (cancelled || flyingRef.current) {
      resetDragStyle(true);
      return;
    }
    const now = performance.now();
    // Короткий тап без движения — переворот карточки.
    if (!d.moved && now - d.startT < 600) {
      resetDragStyle(false);
      toggleFlip();
      return;
    }
    const paused = now - d.lastT > 140;
    const vx = paused ? 0 : d.vx;
    const horizontal = Math.abs(d.dx) > Math.abs(d.dy) * 0.6;
    // Резкий короткий флик не должен уносить карточку: для свайпа по скорости
    // нужно сдвинуть её хотя бы на 48 px.
    const flickable = Math.abs(d.dx) > 48;
    let dir: SwipeDir | null = null;
    if (horizontal) {
      if (d.dx > 0 && (d.dx > THRESHOLD || (flickable && vx > VELOCITY))) dir = 'know';
      else if (d.dx < 0 && (-d.dx > THRESHOLD || (flickable && vx < -VELOCITY))) dir = 'learn';
    }
    if (dir) commit(dir, d.dy);
    else resetDragStyle(true);
  };

  const onSpeakClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (e.type === 'click') speak(word.en);
  };
  const stopPointer = (e: ReactPointerEvent) => {
    e.stopPropagation();
    if (e.pointerType === 'mouse' && e.button !== 0) return;
  };

  const style = { '--hue': topic.hue } as CSSProperties;
  const watermark = (isEnFirst ? word.en : word.ru).trim().charAt(0).toUpperCase();

  const speakButton = (
    <button
      type="button"
      className="card-speak"
      aria-label={`Произнести: ${word.en}`}
      onPointerDown={stopPointer}
      onClick={onSpeakClick}
    >
      {autoSpeak ? <IconSpeaker size={19} /> : <IconSpeakerOff size={19} />}
    </button>
  );

  return (
    <div
      ref={cardRef}
      className="swipe-card"
      style={style}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => endDrag(e, false)}
      onPointerCancel={(e) => endDrag(e, true)}
      role="group"
      aria-label={`Карточка слова: ${word.en}`}
      data-testid="swipe-card"
    >
      <div className={`card-inner${flipped ? ' is-flipped' : ''}`}>
        {/* ЛИЦЕВАЯ СТОРОНА */}
        <article className="card-face card-front" aria-hidden={flipped} inert={flipped}>
          <div className="card-aura" aria-hidden="true" />
          <span className="card-watermark" aria-hidden="true">
            {watermark}
          </span>

          <header className="card-top">
            <span className="card-tag">
              <i className="topic-dot" />
              {topic.ru}
            </span>
            <span className="card-top-right">
              <span className="card-level">{word.level}</span>
              {isEnFirst && speakButton}
            </span>
          </header>

          <div className="card-main">
            <p className="card-prompt">{isEnFirst ? 'Переведи на русский' : 'Переведи на английский'}</p>
            <div className="card-word-row">
              <h2
                className={`card-word${isEnFirst ? ' card-word--en' : ' card-word--ru'}${wordSizeClass(promptWord)}`}
                lang={isEnFirst ? 'en' : 'ru'}
              >
                {promptWord}
              </h2>
            </div>
            <div className="card-meta">
              {isEnFirst && <span className="card-ipa">/{word.ipa}/</span>}
              <span className="card-pos">{POS_RU[word.pos]}</span>
            </div>
          </div>

          <footer className="card-foot">
            <span className="card-hint">
              <IconFlip size={15} />
              Нажми, чтобы увидеть перевод
            </span>
          </footer>
        </article>

        {/* ОБОРОТНАЯ СТОРОНА */}
        <article className="card-face card-back" aria-hidden={!flipped} inert={!flipped}>
          <div className="card-aura card-aura--back" aria-hidden="true" />

          <header className="card-top">
            <span className="card-tag">
              <i className="topic-dot" />
              {topic.ru}
            </span>
            <span className="card-top-right">
              <span className="card-level">{word.level}</span>
              {speakButton}
            </span>
          </header>

          <div className="card-main card-main--back">
            <p className="card-prompt">{isEnFirst ? 'Перевод' : 'Ответ'}</p>
            {isEnFirst ? (
              <>
                <p className="card-translation" lang="ru">
                  {word.ru}
                </p>
                {word.altRu && word.altRu.length > 0 && (
                  <p className="card-alt" lang="ru">
                    {word.altRu.join(' · ')}
                  </p>
                )}
              </>
            ) : (
              <>
                <div className="card-word-row">
                  <h2 className={`card-word card-word--en${wordSizeClass(word.en)}`} lang="en">
                    {word.en}
                  </h2>
                </div>
                <div className="card-meta">
                  <span className="card-ipa">/{word.ipa}/</span>
                  <span className="card-pos">{POS_RU[word.pos]}</span>
                </div>
              </>
            )}

            {word.exampleEn && word.exampleRu && (
              <blockquote className="card-example">
                <p className="card-example-en" lang="en">
                  {word.exampleEn}
                </p>
                <p className="card-example-ru" lang="ru">
                  {word.exampleRu}
                </p>
              </blockquote>
            )}

            {word.hint && (
              <p className="card-note">
                <IconBulb size={16} />
                <span>{word.hint}</span>
              </p>
            )}
          </div>

          <footer className="card-foot">
            <span className="card-hint">Свайпни вправо, если запомнил</span>
          </footer>
        </article>
      </div>

      <span ref={knowStampRef} className="swipe-stamp swipe-stamp--know" aria-hidden="true">
        Знаю
      </span>
      <span ref={learnStampRef} className="swipe-stamp swipe-stamp--learn" aria-hidden="true">
        Повторю
      </span>
    </div>
  );
});
