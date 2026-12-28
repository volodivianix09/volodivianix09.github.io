import { useMemo, type CSSProperties } from 'react';
import type { Level, ProgressData, SessionConfig, SessionMode, Settings, TopicId } from '../types';
import { LEVELS, TOPICS } from '../data/topics';
import { TOPIC_COUNTS, WORDS } from '../data';
import { buildQueue } from '../lib/deck';
import { overallStats } from '../lib/stats';
import { pluralDays, pluralMinutes, pluralWords } from '../lib/text';
import { ProgressRing } from '../components/ProgressRing';
import { IconArrowRight, IconCards, IconClock, IconFlame } from '../components/Icons';

interface StudyHubProps {
  progress: ProgressData;
  config: SessionConfig;
  onConfigChange: (patch: Partial<SessionConfig>) => void;
  onUpdateSettings: (patch: Partial<Settings>) => void;
  onStart: () => void;
}

const SIZES = [10, 20, 30] as const;

const MODES: { id: SessionMode; label: string }[] = [
  { id: 'smart', label: 'Умный' },
  { id: 'new', label: 'Новые' },
  { id: 'review', label: 'Повторение' },
];

export function StudyHub({ progress, config, onConfigChange, onUpdateSettings, onStart }: StudyHubProps) {
  const now = Date.now();
  const overall = useMemo(() => overallStats(progress, now, WORDS.length), [progress, now]);
  const preview = useMemo(
    () => buildQueue(WORDS, progress.cards, config, now).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [progress.cards, config, now],
  );

  const hour = new Date(now).getHours();
  const greet = hour < 5 ? 'Доброй ночи' : hour < 12 ? 'Доброе утро' : hour < 18 ? 'Добрый день' : 'Добрый вечер';
  const left = Math.max(0, overall.dailyGoal - overall.todayReviewed);
  const minutes = Math.max(1, Math.round(preview * 0.22));
  const direction = progress.settings.direction;

  let emptyReason = '';
  if (preview === 0) {
    if (config.mode === 'new') {
      emptyReason = 'Все слова этой подборки уже открыты. Попробуй режим «Умный» или «Повторение».';
    } else if (config.mode === 'review') {
      emptyReason = 'В этой подборке пока нечего повторять — сначала открой новые слова.';
    } else {
      emptyReason = 'Для этой подборки нет слов. Выбери другую тему или уровень.';
    }
  }

  const setTopic = (topic: TopicId | 'all') => onConfigChange({ topic });
  const setLevel = (level: Level | 'all') => onConfigChange({ level });

  return (
    <section className="hub screen-enter" aria-labelledby="hub-title">
      <div className="hub-left">
        <p className="hub-greet">{greet}!</p>
        <h1 id="hub-title" className="hub-title">
          Слова, которые остаются<span className="hub-title-dot">.</span>
        </h1>
        <p className="hub-lead">
          Свайпай карточки: вправо — знаю, влево — ещё не знаю. Lexi вернёт слово ровно тогда, когда ты начнёшь его
          забывать.
        </p>

        <div className="hub-goal card-panel">
          <ProgressRing
            value={overall.dailyGoal > 0 ? overall.todayReviewed / overall.dailyGoal : 0}
            size={86}
            stroke={8}
            color={overall.goalReached ? 'var(--know)' : 'var(--accent)'}
            ariaLabel={`Дневная цель: ${overall.todayReviewed} из ${overall.dailyGoal}`}
          >
            <span className="goal-num num">
              {overall.todayReviewed}
              <small>/{overall.dailyGoal}</small>
            </span>
          </ProgressRing>
          <div className="hub-goal-text">
            <p className="hub-goal-title">{overall.goalReached ? 'Цель на сегодня выполнена' : 'Цель на сегодня'}</p>
            <p className="hub-goal-sub">
              {overall.goalReached
                ? `Отличный темп! Серия — ${overall.streak} ${pluralDays(overall.streak)}.`
                : `Осталось ${left} ${pluralWords(left)} — это около ${Math.max(1, Math.round(left * 0.18))} ${pluralMinutes(Math.max(1, Math.round(left * 0.18)))}.`}
            </p>
            <span className={`hub-streak${overall.streak > 0 ? ' is-hot' : ''}`}>
              <IconFlame size={15} />
              Серия: <b className="num">{overall.streak}</b> {pluralDays(overall.streak)}
            </span>
          </div>
        </div>

        <div className="hub-stats" role="list">
          <div className="hub-stat" role="listitem">
            <span className="hub-stat-num num">{overall.mastered}</span>
            <span className="hub-stat-label">освоено</span>
          </div>
          <div className="hub-stat" role="listitem">
            <span className="hub-stat-num num">{overall.learning > 0 ? overall.learning : 0}</span>
            <span className="hub-stat-label">в процессе</span>
          </div>
          <div className="hub-stat" role="listitem">
            <span className="hub-stat-num num">{overall.fresh}</span>
            <span className="hub-stat-label">новых слов</span>
          </div>
        </div>
      </div>

      <div className="hub-setup card-panel">
        <div className="setup-head">
          <h2 className="setup-title">Новый подход</h2>
          <span className="setup-badge">
            <IconClock size={14} />≈ {minutes} мин
          </span>
        </div>

        <div className="setup-field">
          <span className="setup-label" id="lbl-direction">
            Направление
          </span>
          <div className="seg seg--wide seg--stack" role="group" aria-labelledby="lbl-direction">
            <button
              type="button"
              className={`seg-btn${direction === 'en-ru' ? ' is-active' : ''}`}
              aria-pressed={direction === 'en-ru'}
              data-testid="dir-en-ru"
              onClick={() => onUpdateSettings({ direction: 'en-ru' })}
            >
              <span>EN → RU</span>
              <span className="seg-sub">вижу английский</span>
            </button>
            <button
              type="button"
              className={`seg-btn${direction === 'ru-en' ? ' is-active' : ''}`}
              aria-pressed={direction === 'ru-en'}
              data-testid="dir-ru-en"
              onClick={() => onUpdateSettings({ direction: 'ru-en' })}
            >
              <span>RU → EN</span>
              <span className="seg-sub">вижу русский</span>
            </button>
          </div>
        </div>

        <div className="setup-field">
          <span className="setup-label">Тема</span>
          <div className="chip-scroll" role="group" aria-label="Тема">
            <button
              type="button"
              className={`topic-chip${config.topic === 'all' ? ' is-active' : ''}`}
              style={{ '--hue': 262 } as CSSProperties}
              aria-pressed={config.topic === 'all'}
              onClick={() => setTopic('all')}
            >
              <i className="topic-dot" />
              Все темы
            </button>
            {TOPICS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`topic-chip${config.topic === t.id ? ' is-active' : ''}`}
                style={{ '--hue': t.hue } as CSSProperties}
                aria-pressed={config.topic === t.id}
                onClick={() => setTopic(t.id)}
              >
                <i className="topic-dot" />
                {t.ru}
                <span className="chip-count num">{TOPIC_COUNTS[t.id] ?? 0}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="setup-field">
          <span className="setup-label">Уровень</span>
          <div className="seg seg--wide seg--compact" role="group" aria-label="Уровень">
            <button
              type="button"
              className={`seg-btn${config.level === 'all' ? ' is-active' : ''}`}
              aria-pressed={config.level === 'all'}
              onClick={() => setLevel('all')}
            >
              Все
            </button>
            {LEVELS.map((lv) => (
              <button
                key={lv}
                type="button"
                className={`seg-btn${config.level === lv ? ' is-active' : ''}`}
                aria-pressed={config.level === lv}
                onClick={() => setLevel(lv)}
              >
                {lv}
              </button>
            ))}
          </div>
        </div>

        <div className="setup-grid">
          <div className="setup-field">
            <span className="setup-label">Слов в подходе</span>
            <div className="seg seg--compact" role="group" aria-label="Слов в подходе">
              {SIZES.map((n) => (
                <button
                  key={n}
                  type="button"
                  className={`seg-btn${config.size === n ? ' is-active' : ''}`}
                  aria-pressed={config.size === n}
                  onClick={() => onConfigChange({ size: n })}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>

          <div className="setup-field">
            <span className="setup-label">Что тренируем</span>
            <div className="seg seg--compact" role="group" aria-label="Режим подхода">
              {MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`seg-btn${config.mode === m.id ? ' is-active' : ''}`}
                  aria-pressed={config.mode === m.id}
                  onClick={() => onConfigChange({ mode: m.id })}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <button
          type="button"
          className="btn btn-primary hub-start"
          disabled={preview === 0}
          onClick={onStart}
          data-testid="start-session"
        >
          <IconCards size={20} />
          <span>{preview > 0 ? `Начать подход · ${preview} ${pluralWords(preview)}` : 'Нет слов для подхода'}</span>
          {preview > 0 && <IconArrowRight size={19} className="hub-start-arrow" />}
        </button>
        {emptyReason && <p className="setup-empty">{emptyReason}</p>}
      </div>
    </section>
  );
}
