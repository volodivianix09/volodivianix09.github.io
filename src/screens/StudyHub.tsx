import { useMemo, useState, type CSSProperties } from 'react';
import type { Level, ProgressData, SessionConfig, SessionFormat, SessionMode, Settings, TopicId, Word } from '../types';
import { LEVELS, TOPIC_BY_ID } from '../data/topics';
import { WORDS_TOTAL } from '../data';
import { useWords } from '../hooks/useWords';
import { buildQueue, countsFor } from '../lib/deck';
import { overallStats, dayKey } from '../lib/stats';
import { levelForXp } from '../lib/level';
import { speak } from '../lib/speech';
import { pluralDays, pluralMinutes, pluralWords } from '../lib/text';
import { ProgressRing } from '../components/ProgressRing';
import { TopicPicker, selectedTopicsLabel } from '../components/TopicPicker';
import {
  IconArrowRight,
  IconBolt,
  IconCards,
  IconChevronDown,
  IconClock,
  IconFlame,
  IconRepeat,
  IconSettings,
  IconSpeaker,
  IconSparkle,
  IconStar,
  IconTarget,
} from '../components/Icons';

interface StudyHubProps {
  progress: ProgressData;
  config: SessionConfig;
  onConfigChange: (patch: Partial<SessionConfig>) => void;
  onUpdateSettings: (patch: Partial<Settings>) => void;
  onStart: (pool: Word[]) => void;
  onStartIds: (ids: string[], config: SessionConfig, pool: Word[]) => void;
  onToggleFavorite: (wordId: string) => void;
}

const SIZES = [10, 20, 30] as const;

const MODES: { id: SessionMode; label: string; hint: string }[] = [
  { id: 'smart', label: 'Умный', hint: 'Сначала слова к повторению, затем новые' },
  { id: 'new', label: 'Новые', hint: 'Только новые слова' },
  { id: 'review', label: 'Повторение', hint: 'Только изученные слова к повторению' },
];

const FORMATS: { id: SessionFormat; label: string; hint: string }[] = [
  { id: 'cards', label: 'Карточки', hint: 'Свайпы: вправо — знаю, влево — повторить. Привычный и самый быстрый способ.' },
  { id: 'choice', label: 'Тест', hint: 'Четыре варианта перевода. Быстрая проверка понимания без письма.' },
  { id: 'typing', label: 'Печать', hint: 'Вспомни перевод и напиши его. Сильнее всего закрепляет слова в активной памяти.' },
  { id: 'listening', label: 'Аудио', hint: 'Услышь слово и выбери перевод. Понимание на слух тренируется отдельно.' },
  { id: 'mixed', label: 'Микс', hint: 'Карточки, тест, печать и аудирование чередуются внутри одного подхода.' },
];

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function StudyHub({
  progress,
  config,
  onConfigChange,
  onUpdateSettings,
  onStart,
  onStartIds,
  onToggleFavorite,
}: StudyHubProps) {
  const [setupOpen, setSetupOpen] = useState(false);
  const now = Date.now();
  const overall = useMemo(() => overallStats(progress, now, WORDS_TOTAL), [progress, now]);
  const level = useMemo(() => levelForXp(overall.xp), [overall.xp]);

  const selectedTopics = progress.settings.topics;
  const { words: pool, loading } = useWords(selectedTopics);
  const format: SessionFormat = progress.settings.sessionFormat;

  const preview = useMemo(() => {
    if (!pool) return null;
    return buildQueue(pool, progress.cards, { ...config, format, topic: 'all' }, now).length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pool, progress.cards, config, format, now]);

  const counts = useMemo(() => (pool ? countsFor(pool, progress.cards, now) : null), [pool, progress.cards, now]);

  // Быстрые колоды: слабые слова (были забывания), избранное и то, что уже пора повторить.
  const quickDecks = useMemo(() => {
    if (!pool) return [];
    const favoriteSet = new Set(progress.favorites);
    const favorites = pool.filter((w) => favoriteSet.has(w.id));
    const weak = pool
      .filter((w) => {
        const c = progress.cards[w.id];
        return c !== undefined && c.lapses > 0 && c.phase !== 'mastered' && c.lastReviewedAt !== null;
      })
      .sort((a, b) => {
        const ca = progress.cards[a.id];
        const cb = progress.cards[b.id];
        return (cb?.lapses ?? 0) - (ca?.lapses ?? 0) || (ca?.dueAt ?? 0) - (cb?.dueAt ?? 0);
      });
    const due = pool
      .filter((w) => {
        const c = progress.cards[w.id];
        return c !== undefined && c.lastReviewedAt !== null && c.dueAt <= now;
      })
      .sort((a, b) => (progress.cards[a.id]?.dueAt ?? 0) - (progress.cards[b.id]?.dueAt ?? 0));

    const decks: { id: string; label: string; hint: string; ids: string[]; tone: string; icon: typeof IconBolt }[] = [];
    if (due.length > 0) {
      decks.push({
        id: 'due',
        label: 'Пора повторить',
        hint: `${due.length} ${pluralWords(due.length)} ждут повторения`,
        ids: due.slice(0, 30).map((w) => w.id),
        tone: 'var(--accent)',
        icon: IconRepeat,
      });
    }
    if (weak.length > 0) {
      decks.push({
        id: 'weak',
        label: 'Слабые слова',
        hint: `${weak.length} ${pluralWords(weak.length)} с забываниями`,
        ids: weak.slice(0, 30).map((w) => w.id),
        tone: 'var(--learn)',
        icon: IconTarget,
      });
    }
    if (favorites.length > 0) {
      decks.push({
        id: 'favorites',
        label: 'Избранное',
        hint: `${favorites.length} ${pluralWords(favorites.length)} в подборке`,
        ids: favorites.slice(0, 50).map((w) => w.id),
        tone: 'var(--sun)',
        icon: IconStar,
      });
    }
    return decks;
  }, [pool, progress.favorites, progress.cards, now]);

  // Слово дня: детерминированно выбирается из текущего пула по дате.
  const wordOfDay = useMemo(() => {
    if (!pool || pool.length === 0) return null;
    const withExamples = pool.filter((w) => w.exampleEn && w.exampleRu);
    const source = withExamples.length > 0 ? withExamples : pool;
    return source[hashString(dayKey(now)) % source.length] ?? null;
  }, [pool, now]);
  const wotdTopic = wordOfDay ? TOPIC_BY_ID[wordOfDay.topic] : null;
  const wotdFav = wordOfDay ? progress.favorites.includes(wordOfDay.id) : false;

  const hour = new Date(now).getHours();
  const greet = hour < 5 ? 'Доброй ночи' : hour < 12 ? 'Доброе утро' : hour < 18 ? 'Добрый день' : 'Добрый вечер';
  const left = Math.max(0, overall.dailyGoal - overall.todayReviewed);
  const minutes = preview ? Math.max(1, Math.round(preview * 0.22)) : 1;
  const direction = progress.settings.direction;
  const activeFormat = FORMATS.find((f) => f.id === format) ?? FORMATS[0];
  const showCardMode = format === 'cards' || format === 'mixed';
  const isFirstRun = overall.reviewed === 0 && !progress.settings.firstLessonDone;

  let emptyReason = '';
  if (preview === 0) {
    if (config.mode === 'new') {
      emptyReason = 'В выбранных темах уже не осталось новых слов. Попробуй режим «Умный» или «Повторение».';
    } else if (config.mode === 'review') {
      emptyReason = 'В выбранных темах пока нечего повторять — сначала изучи новые слова.';
    } else {
      emptyReason = 'В выбранных темах нет слов к повторению. Выбери другую тему или добавь новые слова.';
    }
  }

  const setLevel = (lv: Level | 'all') => onConfigChange({ level: lv });
  const setTopics = (topics: TopicId[]) => onUpdateSettings({ topics });

  const startDisabled = preview === null || preview === 0;
  const startLabel = loading
    ? 'Загружаем слова…'
    : preview && preview > 0
      ? `${isFirstRun ? 'Первый подход' : 'Начать подход'} · ${preview} ${pluralWords(preview)}`
      : 'Нет слов для подхода';
  const StartIcon =
    format === 'cards' ? IconCards : format === 'typing' ? IconBolt : format === 'listening' ? IconSpeaker : IconTarget;

  return (
    <section className="hub screen-enter" aria-labelledby="hub-title">
      <div className="hub-hero">
        <p className="hub-greet">{greet}!</p>
        <h1 id="hub-title" className="hub-title">
          Слова, которые остаются<span className="hub-title-dot">.</span>
        </h1>
        <p className="hub-lead">Короткий подход — и слова переходят из «узнаю» в «знаю».</p>
      </div>

      <div className="hub-overview">
        <div className="hub-level" aria-label={`Уровень ${level.number}: ${level.title}, ${overall.xp} XP`}>
          <span className="hub-level-badge num">{level.number}</span>
          <div className="hub-level-text">
            <div className="hub-level-row">
              <b className="hub-level-title">{level.title}</b>
              <span className="hub-level-xp num">
                {overall.xp} XP{level.nextXp !== null ? ` · ещё ${level.toNext} до ${level.number + 1}-го` : ' · максимум'}
              </span>
            </div>
            <div className="hub-level-bar" aria-hidden="true">
              <span style={{ transform: `scaleX(${level.progress})` }} />
            </div>
          </div>
        </div>

        <div className="hub-goal card-panel">
          <ProgressRing
            value={overall.dailyGoal > 0 ? overall.todayReviewed / overall.dailyGoal : 0}
            size={86}
            stroke={8}
            color={overall.goalReached ? 'var(--know)' : 'var(--accent)'}
            ariaLabel={`Цель на сегодня: ${overall.todayReviewed} из ${overall.dailyGoal}`}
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
                ? `Отличная работа! Серия — ${overall.streak} ${pluralDays(overall.streak)}.`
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

      <div className="hub-setup card-panel" id="hub-setup">
        <div className="setup-head">
          <h2 className="setup-title">Новый подход</h2>
          <span className="setup-badge">
            <IconClock size={14} />≈ {minutes} мин
          </span>
        </div>

        <div className="hub-cta">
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
            <StartIcon size={20} />
            <span>{startLabel}</span>
            {!startDisabled && <IconArrowRight size={19} className="hub-start-arrow" />}
          </button>
          {emptyReason ? (
            <p className="setup-empty">{emptyReason}</p>
          ) : isFirstRun && preview && preview > 0 ? (
            <p className="hub-firsttip">
              <IconSparkle size={14} />
              <span>
                Вправо — «знаю», влево — «повторить». Ошибки не страшны: Lexi вернёт слово в этом же подходе.
              </span>
            </p>
          ) : counts && counts.due > 0 && config.mode === 'smart' ? (
            <p className="setup-footnote">
              В подборке {counts.due} {pluralWords(counts.due)} к повторению и {counts.fresh} новых.
            </p>
          ) : (
            <p className="setup-footnote">
              {activeFormat.label} · {direction === 'en-ru' ? 'EN → RU' : 'RU → EN'} · {config.size} слов
            </p>
          )}
        </div>

        <button
          type="button"
          className="setup-toggle"
          aria-expanded={setupOpen}
          aria-controls="setup-fields"
          onClick={() => setSetupOpen((v) => !v)}
          data-testid="setup-toggle"
        >
          <span className="setup-toggle-text">
            <span className="setup-toggle-main">
              <IconSettings size={16} />
              Настроить подход
            </span>
            <span className="setup-toggle-sub">
              {activeFormat.label} · {direction === 'en-ru' ? 'EN → RU' : 'RU → EN'} · {config.level === 'all' ? 'все уровни' : config.level} · {config.size} слов
            </span>
          </span>
          <IconChevronDown size={17} className="setup-toggle-chev" />
        </button>

        <div id="setup-fields" className={`setup-fields${setupOpen ? ' is-open' : ''}`}>
          <p className="setup-fields-title">Настройки подхода</p>

          <div className="setup-field">
            <span className="setup-label" id="lbl-format">
              Формат
            </span>
            <div className="seg seg--wide seg--compact format-seg" role="group" aria-labelledby="lbl-format">
              {FORMATS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`seg-btn${format === f.id ? ' is-active' : ''}`}
                  aria-pressed={format === f.id}
                  data-testid={`format-${f.id}`}
                  onClick={() => onUpdateSettings({ sessionFormat: f.id })}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <p className="setup-hint">{activeFormat.hint}</p>
          </div>

          {showCardMode && (
            <div className="setup-field">
              <span className="setup-label" id="lbl-cardmode">
                Показ перевода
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
          )}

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
              <span className="setup-label">Режим подбора</span>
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
        </div>
      </div>

      {quickDecks.length > 0 && (
        <div className="hub-quick" role="group" aria-label="Быстрые тренировки">
          <h2 className="hub-section-title">Быстрый старт</h2>
          <div className="hub-quick-row">
            {quickDecks.map((deck) => {
              const Icon = deck.icon;
              return (
                <button
                  key={deck.id}
                  type="button"
                  className="quick-deck"
                  style={{ '--tone': deck.tone } as CSSProperties}
                  onClick={() => onStartIds(deck.ids, { ...config, mode: 'smart' }, pool ?? [])}
                  data-testid={`quick-${deck.id}`}
                >
                  <span className="quick-deck-icon">
                    <Icon size={18} />
                  </span>
                  <span className="quick-deck-text">
                    <b>{deck.label}</b>
                    <span>{deck.hint}</span>
                  </span>
                  <IconArrowRight size={17} className="quick-deck-arrow" />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {wordOfDay && wotdTopic && (
        <article className="wotd card-panel hub-wotd" style={{ '--hue': wotdTopic.hue } as CSSProperties}>
          <div className="wotd-head">
            <span className="wotd-eyebrow">
              <IconSparkle size={14} /> Слово дня
            </span>
            <span className="wotd-topic">
              <i className="topic-dot" />
              {wotdTopic.ru} · {wordOfDay.level}
            </span>
          </div>
          <div className="wotd-main">
            <div className="wotd-words">
              <p className="wotd-en" lang="en">
                {wordOfDay.en}
              </p>
              <p className="wotd-ru" lang="ru">
                {wordOfDay.ru}
              </p>
            </div>
            <div className="wotd-actions">
              <button
                type="button"
                className="icon-btn wotd-btn"
                aria-label={`Произнести: ${wordOfDay.en}`}
                onClick={() => speak(wordOfDay.en)}
              >
                <IconSpeaker size={18} />
              </button>
              <button
                type="button"
                className={`icon-btn wotd-btn${wotdFav ? ' is-active' : ''}`}
                aria-label={wotdFav ? 'Убрать из избранного' : 'В избранное'}
                aria-pressed={wotdFav}
                onClick={() => onToggleFavorite(wordOfDay.id)}
                data-testid="wotd-favorite"
              >
                <IconStar size={18} fill={wotdFav ? 'currentColor' : 'none'} />
              </button>
            </div>
          </div>
          {wordOfDay.exampleEn && wordOfDay.exampleRu && (
            <div className="wotd-example">
              <p lang="en">{wordOfDay.exampleEn}</p>
              <p lang="ru">{wordOfDay.exampleRu}</p>
            </div>
          )}
        </article>
      )}
    </section>
  );
}
