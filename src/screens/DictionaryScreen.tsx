import { useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { CardState, ProgressData, TopicId, Word } from '../types';
import { POS_RU, TOPIC_BY_ID, TOPICS } from '../data/topics';
import { ALL_TOPIC_IDS, WORDS_TOTAL } from '../data';
import { useWords } from '../hooks/useWords';
import { speak } from '../lib/speech';
import { pluralWords } from '../lib/text';
import {
  IconBulb,
  IconChevronDown,
  IconSearch,
  IconSpeaker,
  IconX,
} from '../components/Icons';

interface DictionaryScreenProps {
  progress: ProgressData;
}

const PAGE = 60;

type Status = 'fresh' | 'learning' | 'mastered';

function statusOf(card: CardState | undefined): Status {
  if (!card || card.lastReviewedAt === null) return 'fresh';
  return card.phase === 'mastered' ? 'mastered' : 'learning';
}

const STATUS_LABEL: Record<Status, string> = {
  fresh: 'Новое',
  learning: 'Учу',
  mastered: 'Освоено',
};

function normalize(s: string): string {
  return s.toLowerCase().replace(/ё/g, 'е').trim();
}

export function DictionaryScreen({ progress }: DictionaryScreenProps) {
  const [query, setQuery] = useState('');
  const [topic, setTopic] = useState<TopicId | 'all'>('all');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const deferredQuery = useDeferredValue(query);
  const inputRef = useRef<HTMLInputElement>(null);
  // Словарь ищет по всей базе — чанки всех тем подгружаются лениво при открытии экрана.
  const { words, loading } = useWords(ALL_TOPIC_IDS);

  useEffect(() => {
    setLimit(PAGE);
  }, [deferredQuery, topic]);

  const filtered = useMemo(() => {
    if (!words) return [];
    const q = normalize(deferredQuery);
    return words.filter((w) => {
      if (topic !== 'all' && w.topic !== topic) return false;
      if (!q) return true;
      if (normalize(w.en).includes(q) || normalize(w.ru).includes(q)) return true;
      return (w.altRu ?? []).some((a) => normalize(a).includes(q));
    });
  }, [words, deferredQuery, topic]);

  const visible = filtered.slice(0, limit);
  const hasMore = filtered.length > visible.length;

  const resetFilters = () => {
    setQuery('');
    setTopic('all');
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
            placeholder="Поиск по слову или переводу"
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

        <div className="chip-scroll" role="group" aria-label="Фильтр по темам">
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
        </div>
      </div>

      <div className="dict-meta" aria-live="polite">
        <span>
          {loading
            ? 'Загружаем слова…'
            : deferredQuery || topic !== 'all'
              ? `Найдено: ${filtered.length.toLocaleString('ru-RU')} ${pluralWords(filtered.length)}`
              : `Все слова: ${WORDS_TOTAL.toLocaleString('ru-RU')}`}
        </span>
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
          <p className="empty-text">Попробуй изменить запрос или выбрать другую тему.</p>
          <button type="button" className="btn btn-soft" onClick={resetFilters}>
            Сбросить фильтры
          </button>
        </div>
      ) : (
        <ul className="dict-list" data-testid="dict-list">
          {visible.map((w: Word) => {
            const card = progress.cards[w.id];
            const status = statusOf(card);
            const t = TOPIC_BY_ID[w.topic];
            const open = expanded === w.id;
            return (
              <li
                key={w.id}
                className={`dict-item card-panel${open ? ' is-open' : ''}`}
                style={{ '--hue': t.hue } as CSSProperties}
              >
                <button
                  type="button"
                  className="dict-row"
                  aria-expanded={open}
                  onClick={() => {
                    const next = open ? null : w.id;
                    setExpanded(next);
                    if (next) speak(w.en);
                  }}
                >
                  <span className={`dict-status dict-status--${status}`} aria-hidden="true" />
                  <span className="sr-only">{STATUS_LABEL[status]}: </span>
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

                {open && (
                  <div className="dict-body">
                    <div className="dict-body-head">
                      <div className="dict-body-meta">
                        <span className="dict-ipa">/{w.ipa}/</span>
                        <span className="dict-pos">{POS_RU[w.pos]}</span>
                        <span className={`dict-badge dict-badge--${status}`}>{STATUS_LABEL[status]}</span>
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
