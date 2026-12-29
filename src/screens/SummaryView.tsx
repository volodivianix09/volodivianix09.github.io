import { useEffect, useMemo, useRef, type CSSProperties } from 'react';
import type { SwipeDir, Word } from '../types';
import { getWord } from '../data';
import type { SummaryState } from '../hooks/useStudySession';
import { pluralDays, pluralWords } from '../lib/text';
import { ProgressRing } from '../components/ProgressRing';
import {
  IconArrowLeft,
  IconCheck,
  IconRepeat,
  IconSparkle,
} from '../components/Icons';

interface SummaryViewProps {
  summary: SummaryState;
  streak: number;
  todayReviewed: number;
  dailyGoal: number;
  onAgain: () => void;
  onRetryHard: () => void;
  onHome: () => void;
}

interface Aggregated {
  word: Word;
  dir: SwipeDir;
  /** Слово хотя бы раз свайпнули влево за подход. */
  hard: boolean;
  intervalLabel: string;
  xp: number;
  mastered: boolean;
}

const CONFETTI_COLORS = ['#FFB454', '#FF6B81', '#6C5CFF', '#2ED3A6', '#4CC3FF', '#F368E0'];

export function SummaryView({ summary, streak, todayReviewed, dailyGoal, onAgain, onRetryHard, onHome }: SummaryViewProps) {
  const { result } = summary;
  const titleRef = useRef<HTMLHeadingElement>(null);

  // После последнего свайпа фокус переезжает на заголовок итогов.
  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
  }, []);

  const { rows, known, learned, xp, newlyMastered } = useMemo(() => {
    const map = new Map<string, Aggregated>();
    let totalXp = 0;
    let newMastered = 0;
    for (const item of result.items) {
      const word = getWord(item.wordId);
      if (!word) continue;
      totalXp += item.xp;
      if (item.becameMastered) newMastered += 1;
      const prev = map.get(item.wordId);
      map.set(item.wordId, {
        word,
        dir: item.dir,
        hard: Boolean(prev?.hard || item.dir === 'learn'),
        intervalLabel: item.intervalLabel,
        xp: (prev?.xp ?? 0) + item.xp,
        mastered: Boolean(prev?.mastered || item.becameMastered),
      });
    }
    // «Знаю» считается по первой попытке: если слово сначала свайпнули влево,
    // оно попадает в трудные, даже если потом вспомнили.
    const list = [...map.values()];
    const knownFirst = list.filter((r) => !r.hard).length;
    return {
      rows: list,
      known: knownFirst,
      learned: list.length - knownFirst,
      xp: totalXp,
      newlyMastered: newMastered,
    };
  }, [result.items]);

  const total = rows.length;
  const ratio = total > 0 ? known / total : 0;
  const hardCount = learned;

  let title = 'Подход завершён';
  if (total > 0 && learned === 0) title = 'Чисто! Все слова знакомы';
  else if (total > 0 && ratio >= 0.8) title = 'Блестящий подход!';
  else if (total > 0 && known === 0) title = 'Теперь эти слова запомнятся';

  return (
    <section className="summary screen-enter" aria-labelledby="summary-title">
      <div className="confetti" aria-hidden="true">
        {Array.from({ length: 22 }).map((_, i) => (
          <i
            key={i}
            style={
              {
                '--i': i,
                '--c': CONFETTI_COLORS[i % CONFETTI_COLORS.length],
              } as CSSProperties
            }
          />
        ))}
      </div>

      <div className="summary-card card-panel">
        <div className="summary-hero">
          <ProgressRing value={ratio} size={128} stroke={11} color="var(--know)" ariaLabel={`Знаю ${known} из ${total}`}>
            <div className="summary-ring-center">
              <IconSparkle size={20} className="summary-ring-icon" />
              <span className="summary-ring-num num">
                {known}
                <small>/{total}</small>
              </span>
              <span className="summary-ring-label">знаю</span>
            </div>
          </ProgressRing>

          <div className="summary-hero-text">
            <p className="summary-eyebrow">Итоги подхода</p>
            <h1 id="summary-title" className="summary-title" tabIndex={-1} ref={titleRef}>
              {title}
            </h1>
            <p className="summary-sub">
              {learned > 0
                ? `С первого раза знаешь ${known} из ${total} ${pluralWords(total)}. Ещё ${learned} ${pluralWords(learned)} — на очереди.`
                : `Все ${total} ${pluralWords(total)} — с первого раза. Так держать!`}
            </p>
            {dailyGoal > 0 && todayReviewed >= dailyGoal && (
              <p className="summary-goal">
                <IconSparkle size={14} /> Цель на сегодня выполнена: {todayReviewed} из {dailyGoal}
              </p>
            )}
          </div>
        </div>

        <div className="summary-stats" role="list">
          <div className="summary-stat" role="listitem">
            <b className="num">+{xp}</b>
            <span>опыта</span>
          </div>
          <div className="summary-stat" role="listitem">
            <b className="num">{streak}</b>
            <span>{pluralDays(streak)} подряд</span>
          </div>
          <div className="summary-stat" role="listitem">
            <b className="num">{newlyMastered}</b>
            <span>освоено впервые</span>
          </div>
        </div>

        <div className="summary-list-wrap">
          <h2 className="summary-list-title">
            Слова подхода <span className="summary-list-count num">{rows.length}</span>
          </h2>
          <ul className="summary-list" data-testid="summary-list" tabIndex={0} aria-label="Слова подхода">
            {rows.map((row) => (
              <li key={row.word.id} className={`summary-row summary-row--${row.hard ? 'learn' : 'know'}`}>
                <span className="summary-row-icon" aria-hidden="true">
                  {row.hard ? <IconRepeat size={15} /> : <IconCheck size={16} />}
                </span>
                <span className="summary-row-words">
                  <b lang="en">{row.word.en}</b>
                  <span lang="ru">{row.word.ru}</span>
                </span>
                <span className="summary-row-meta">
                  {row.hard ? 'скоро повторим' : `через ${row.intervalLabel}`}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="summary-actions">
          <button type="button" className="btn btn-primary summary-btn" onClick={onAgain} data-testid="summary-again">
            Ещё подход
          </button>
          {hardCount > 0 && (
            <button type="button" className="btn btn-soft summary-btn" onClick={onRetryHard} data-testid="summary-retry">
              <IconRepeat size={18} />
              Повторить трудные · {hardCount}
            </button>
          )}
          <button type="button" className="btn btn-ghost summary-home" onClick={onHome}>
            <IconArrowLeft size={17} />
            На главную
          </button>
        </div>
      </div>
    </section>
  );
}
