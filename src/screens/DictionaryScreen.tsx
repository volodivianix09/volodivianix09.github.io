import { useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { CardState, Level, ProgressData, TopicId, Word } from '../types';
import { LEVELS, POS_RU, TOPIC_BY_ID, TOPICS } from '../data/topics';
import { ALL_TOPIC_IDS, WORDS_TOTAL } from '../data';
import { useWords } from '../hooks/useWords';
import { ChipRow } from '../components/ChipRow';
import { speak } from '../lib/speech';
import { pluralWords } from '../lib/text';
import {
  IconBulb,
  IconChevronDown,
  IconSearch,
  IconSpeaker,
  IconStar,
  IconX,
} from '../components/Icons';

interface DictionaryScreenProps {
  progress: ProgressData;
  onToggleFavorite: (wordId: string) => void;
}

const PAGE = 60;

type Status = 'fresh' | 'learning' | 'mastered';
type StatusFilter = Status | 'favorite' | 'all';

function statusOf(card: CardState | undefined): Status {
  if (!card || card.lastReviewedAt === null) return 'fresh';
  return card.phase === 'mastered' ? 'mastered' : 'learning';
}

const STATUS_LABEL: Record<Status, string> = {
  fresh: 'Новое',
  learning: 'Учу',
  mastered: 'Освоено',
};

const STATUS_FILTERS: { id: StatusFilter; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'fresh', label: 'Новые' },
  { id: 'learning', label: 'Учу' },
  { id: 'mastered', label: 'Освоено' },
  { id: 'favorite', label: 'Избранное' },
];

function normalize(s: string): string {
  return s.toLowerCase().replace(/ё/g, 'е').trim();
}

export function DictionaryScreen({ progress, onToggleFavorite }: DictionaryScreenProps) {
  const [query, setQuery] = useState('');
  const [topic, setTopic] = useState<TopicId | 'all'>('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [level, setLevel] = useState<Level | 'all'>('all');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const deferredQuery = useDeferredValue(query);
  const inputRef = useRef<HTMLInputElement>(null);
  // Словарь ищет по всей базе — чанки всех тем подгружаются лениво при открытии экрана.
  const { words, loading } = useWords(ALL_TOPIC_IDS);

  const favoriteSet = useMemo(() => new Set(progress.favorites), [progress.favorites]);

  useEffect(() => {
    setLimit(PAGE);
  }, [deferredQuery, topic, status, level]);

  // Сначала поиск/тема/уровень — по ним считаются счётчики статусов.
  const base = useMemo(() => {
    if (!words) return [];
    const q = normalize(deferredQuery);
    return words.filter((w) => {
      if (topic !== 'all' && w.topic !== topic) return false;
      if (level !== 'all' && w.level !== level) return false;
      if (!q) return true;
      if (normalize(w.en).includes(q) || normalize(w.ru).includes(q)) return true;
      if ((w.altRu ?? []).some((a) => normalize(a).includes(q))) return true;
      return (w.forms ?? []).some((f) => normalize(f).includes(q));
    });
  }, [words, deferredQuery, topic, level]);

  const statusCounts = useMemo(() => {
    const acc: Record<StatusFilter, number> = { all: base.length, fresh: 0, learning: 0, mastered: 0, favorite: 0 };
    for (const w of base) {
      acc[statusOf(progress.cards[w.id])] += 1;
      if (favoriteSet.has(w.id)) acc.favorite += 1;
    }
    return acc;
  }, [base, progress.cards, favoriteSet]);

  const filtered = useMemo(() => {
    if (status === 'all') return base;
    if (status === 'favorite') return base.filter((w) => favoriteSet.has(w.id));
    return base.filter((w) => statusOf(progress.cards[w.id]) === status);
  }, [base, status, progress.cards, favoriteSet]);

  const visible = filtered.slice(0, limit);
  const hasMore = filtered.length > visible.length;
  const isFiltered = deferredQuery.trim() !== '' || topic !== 'all' || status !== 'all' || level !== 'all';
  const onlyFavoritesEmpty =
    status === 'favorite' && deferredQuery.trim() === '' && topic === 'all' && level === 'all';
  const favoritesCount = progress.favorites.length;

  const resetFilters = () => {
    setQuery('');
    setTopic('all');
    setStatus('all');
    setLevel('all');
    setExpanded(null);
  };

  return (
    <section className="screen screen-enter dictionary" aria-labelledby="dict-title">
      <header className="screen-head">
        <h1 id="dict-title" className="screen-title">
          Словарь
        </h1>
        <p className="screen-sub">
          {WORDS_TOTAL.toLocaleString('ru-RU')} {pluralWords(WORDS_TOTAL)} и выражений · 12 тем · уровни A1–C1
        </p>
      </header>

      <div className="dict-controls card-panel">
        <label className="search">
          <IconSearch size={19} className="search-icon" />
          <span className="sr-only">Поиск по словарю</span>
          <input
            ref={inputRef}
            type="search"
            className="search-input"
            placeholder="Слово, перевод или форма (went…)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            data-testid="dict-search"
          />
          {query && (
            <button
              type="button"
              className="search-clear"
              aria-label="Очистить поиск"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
            >
              <IconX size={16} />
            </button>
          )}
        </label>

        <div className="dict-filter-row">
          <div className="dict-status-row" role="group" aria-label="Фильтр по статусу">
            {STATUS_FILTERS.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`filter-chip${status === s.id ? ' is-active' : ''}${s.id === 'favorite' ? ' filter-chip--fav' : ''}`}
                aria-pressed={status === s.id}
                onClick={() => setStatus(s.id)}
                data-testid={`dict-status-${s.id}`}
              >
                {s.label}
                <span className="filter-chip-count num">{statusCounts[s.id]}</span>
              </button>
            ))}
          </div>

          <ChipRow className="chip-scroll--plain" role="group" aria-label="Фильтр по уровню">
            <button
              type="button"
              className={`filter-chip filter-chip--level${level === 'all' ? ' is-active' : ''}`}
              aria-pressed={level === 'all'}
              onClick={() => setLevel('all')}
              data-testid="dict-level-all"
            >
              Все уровни
            </button>
            {LEVELS.map((lv) => (
              <button
                key={lv}
                type="button"
                className={`filter-chip filter-chip--level${level === lv ? ' is-active' : ''}`}
                aria-pressed={level === lv}
                onClick={() => setLevel(lv)}
                data-testid={`dict-level-${lv}`}
              >
                {lv}
              </button>
            ))}
          </ChipRow>
        </div>

        <ChipRow role="group" aria-label="Фильтр по темам">
          <button
            type="button"
            className={`topic-chip${topic === 'all' ? ' is-active' : ''}`}
            style={{ '--hue': 262 } as CSSProperties}
            aria-pressed={topic === 'all'}
            onClick={() => setTopic('all')}
          >
            <i className="topic-dot" />
            Все темы
          </button>
          {TOPICS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`topic-chip${topic === t.id ? ' is-active' : ''}`}
              style={{ '--hue': t.hue } as CSSProperties}
              aria-pressed={topic === t.id}
              onClick={() => setTopic(t.id)}
            >
              <i className="topic-dot" />
              {t.ru}
            </button>
          ))}
        </ChipRow>
      </div>

      <div className="dict-meta" aria-live="polite">
        <span>
          {loading
            ? 'Загружаем слова…'
            : isFiltered
              ? `Найдено: ${filtered.length.toLocaleString('ru-RU')} ${pluralWords(filtered.length)}`
              : `Все слова: ${WORDS_TOTAL.toLocaleString('ru-RU')}`}
        </span>
        {favoritesCount > 0 && status !== 'favorite' && (
          <button type="button" className="dict-meta-link" onClick={() => setStatus('favorite')}>
            <IconStar size={14} /> В избранном: {favoritesCount}
          </button>
        )}
        {isFiltered && (
          <button type="button" className="dict-meta-link" onClick={resetFilters}>
            Сбросить
          </button>
        )}
      </div>

      {loading ? (
        <div className="dict-skeleton card-panel" role="status" aria-live="polite">
          <span className="spinner" aria-hidden="true" />
          <p>Загружаем словарь…</p>
        </div>
      ) : visible.length === 0 ? (
        <div className="empty card-panel">
          <span className="empty-icon">
            <IconSearch size={26} />
          </span>
          <h2 className="empty-title">Ничего не нашлось</h2>
          <p className="empty-text">
            {onlyFavoritesEmpty
              ? 'В избранном пока пусто. Нажми на звёздочку у слова — оно появится здесь и в быстрых тренировках.'
              : 'Попробуй изменить запрос или сбросить фильтры.'}
          </p>
          {isFiltered && (
            <button type="button" className="btn btn-soft" onClick={resetFilters}>
              Сбросить фильтры
            </button>
          )}
        </div>
      ) : (
        <ul className="dict-list" data-testid="dict-list">
          {visible.map((w: Word) => {
            const card = progress.cards[w.id];
            const st = statusOf(card);
            const t = TOPIC_BY_ID[w.topic];
            const open = expanded === w.id;
            const fav = favoriteSet.has(w.id);
            return (
              <li
                key={w.id}
                className={`dict-item card-panel${open ? ' is-open' : ''}`}
                style={{ '--hue': t.hue } as CSSProperties}
              >
                <div className="dict-head">
                  <button
                    type="button"
                    className="dict-row"
                    aria-expanded={open}
                    onClick={() => {
                      const next = open ? null : w.id;
                      setExpanded(next);
                      if (next && progress.settings.autoSpeak) speak(w.en);
                    }}
                  >
                    <span className={`dict-status dict-status--${st}`} aria-hidden="true" />
                    <span className="sr-only">{STATUS_LABEL[st]}: </span>
                    <span className="dict-words">
                      <span className="dict-en" lang="en">
                        {w.en}
                      </span>
                      <span className="dict-ru" lang="ru">
                        {w.ru}
                      </span>
                    </span>
                    <span className="dict-side">
                      <span className="dict-topic-dot topic-dot" title={t.ru} />
                      <span className="dict-level">{w.level}</span>
                      <IconChevronDown size={18} className="dict-chevron" />
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`dict-fav${fav ? ' is-active' : ''}`}
                    aria-label={fav ? `Убрать из избранного: ${w.en}` : `В избранное: ${w.en}`}
                    aria-pressed={fav}
                    onClick={() => onToggleFavorite(w.id)}
                    data-testid={`dict-fav-${w.id}`}
                  >
                    <IconStar size={17} fill={fav ? 'currentColor' : 'none'} />
                  </button>
                </div>

                {open && (
                  <div className="dict-body">
                    <div className="dict-body-head">
                      <div className="dict-body-meta">
                        <span className="dict-ipa">/{w.ipa}/</span>
                        <span className="dict-pos">{POS_RU[w.pos]}</span>
                        <span className={`dict-badge dict-badge--${st}`}>{STATUS_LABEL[st]}</span>
                      </div>
                      <button
                        type="button"
                        className="icon-btn dict-speak"
                        aria-label={`Произнести: ${w.en}`}
                        onClick={() => speak(w.en)}
                      >
                        <IconSpeaker size={19} />
                      </button>
                    </div>

                    {w.exampleEn && w.exampleRu && (
                      <div className="dict-example">
                        <p className="dict-example-en" lang="en">
                          {w.exampleEn}
                        </p>
                        <p className="dict-example-ru" lang="ru">
                          {w.exampleRu}
                        </p>
                      </div>
                    )}

                    {w.altRu && w.altRu.length > 0 && (
                      <p className="dict-alt">
                        <span>Ещё варианты:</span> {w.altRu.join(' · ')}
                      </p>
                    )}
                    {w.forms && w.forms.length > 0 && (
                      <p className="dict-forms">
                        <span>Формы слова:</span> <span lang="en">{w.forms.join(' · ')}</span>
                      </p>
                    )}
                    {w.hint && (
                      <p className="dict-hint">
                        <IconBulb size={15} />
                        <span>{w.hint}</span>
                      </p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {hasMore && (
        <div className="dict-more">
          <button type="button" className="btn btn-soft" onClick={() => setLimit((n) => n + PAGE)}>
            Показать ещё · {filtered.length - visible.length}
          </button>
        </div>
      )}
    </section>
  );
}
