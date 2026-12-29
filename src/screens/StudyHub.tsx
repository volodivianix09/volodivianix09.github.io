import { useMemo } from 'react';
import type { Level, ProgressData, SessionConfig, SessionMode, Settings, TopicId, Word } from '../types';
import { LEVELS } from '../data/topics';
import { WORDS_TOTAL } from '../data';
import { useWords } from '../hooks/useWords';
import { buildQueue } from '../lib/deck';
import { overallStats } from '../lib/stats';
import { pluralDays, pluralMinutes, pluralWords } from '../lib/text';
import { ProgressRing } from '../components/ProgressRing';
import { TopicPicker, selectedTopicsLabel } from '../components/TopicPicker';
import { IconArrowRight, IconCards, IconClock, IconFlame } from '../components/Icons';

interface StudyHubProps {
  progress: ProgressData;
  config: SessionConfig;
  onConfigChange: (patch: Partial<SessionConfig>) => void;
  onUpdateSettings: (patch: Partial<Settings>) => void;
  onStart: (pool: Word[]) => void;
}

const SIZES = [10, 20, 30] as const;

const MODES: { id: SessionMode; label: string }[] = [
  { id: 'smart', label: 'Умный' },
  { id: 'new', label: 'Новые' },
  { id: 'review', label: 'Повторение' },
];

export function StudyHub({ progress, config, onConfigChange, onUpdateSettings, onStart }: StudyHubProps) {
  const now = Date.now();
  const overall = useMemo(() => overallStats(progress, now, WORDS_TOTAL), [progress, now]);

  // Слова выбранных тем подгружаются лениво; пустой список тем в настройках = все темы.
  const selectedTopics = progress.settings.topics;
  const { words: pool, loading } = useWords(selectedTopics);

  const preview = useMemo(() => {
    if (!pool) return null;
    return buildQueue(pool, progress.cards, { ...config, topic: 'all' }, now).length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pool, progress.cards, config, now]);

  const hour = new Date(now).getHours();
  const greet = hour < 5 ? 'Доброй ночи' : hour < 12 ? 'Доброе утро' : hour < 18 ? 'Добрый день' : 'Добрый вечер';
  const left = Math.max(0, overall.dailyGoal - overall.todayReviewed);
  const minutes = preview ? Math.max(1, Math.round(preview * 0.22)) : 1;
  const direction = progress.settings.direction;

  let emptyReason = '';
  if (preview === 0) {
    if (config.mode === 'new') {
      emptyReason = 'Все слова выбранных тем уже открыты. Попробуй режим «Умный» или «Повторение».';
    } else if (config.mode === 'review') {
      emptyReason = 'В выбранных темах пока нечего повторять — сначала открой новые слова.';
    } else {
      emptyReason = 'Для выбранных тем и уровня нет слов. Выбери другой уровень или добавь темы.';
    }
  }

  const setLevel = (level: Level | 'all') => onConfigChange({ level });
  const setTopics = (topics: TopicId[]) => onUpdateSettings({ topics });

  const startDisabled = preview === null || preview === 0;
  const startLabel = loading
    ? 'Загружаем слова…'
    : preview && preview > 0
      ? `Начать подход · ${preview} ${pluralWords(preview)}`
      : 'Нет слов для подхода';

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
            <span className="hub-stat-num num">{overall.learning}</span>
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
          <span className="setup-label" id="lbl-cardmode">
            Карточки
          </span>
          <div className="seg seg--wide" role="group" aria-labelledby="lbl-cardmode">
            <button
              type="button"
              className={`seg-btn${progress.settings.cardMode === 'visible' ? ' is-active' : ''}`}
              aria-pressed={progress.settings.cardMode === 'visible'}
              data-testid="cardmode-visible"
              onClick={() => onUpdateSettings({ cardMode: 'visible' })}
            >
              С переводом
            </button>
            <button
              type="button"
              className={`seg-btn${progress.settings.cardMode === 'quiz' ? ' is-active' : ''}`}
              aria-pressed={progress.settings.cardMode === 'quiz'}
              data-testid="cardmode-quiz"
              onClick={() => onUpdateSettings({ cardMode: 'quiz' })}
            >
              Без перевода
            </button>
          </div>
        </div>

        <div className="setup-field">
          <div className="setup-label-row">
            <span className="setup-label">Темы</span>
            <span className="setup-selected">{selectedTopicsLabel(selectedTopics)}</span>
          </div>
          <TopicPicker selected={selectedTopics} onChange={setTopics} showCounts ariaLabel="Темы для подхода" />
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
          disabled={startDisabled}
          onClick={() => {
            if (pool && preview && preview > 0) onStart(pool);
          }}
          data-testid="start-session"
          aria-busy={loading}
        >
          <IconCards size={20} />
          <span>{startLabel}</span>
          {!startDisabled && <IconArrowRight size={19} className="hub-start-arrow" />}
        </button>
        {emptyReason && <p className="setup-empty">{emptyReason}</p>}
      </div>
    </section>
  );
}
