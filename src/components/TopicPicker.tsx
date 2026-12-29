import type { CSSProperties } from 'react';
import type { TopicId } from '../types';
import { TOPICS } from '../data/topics';
import { TOPIC_STATS } from '../data';
import { plural, pluralWords } from '../lib/text';
import { IconCheck } from './Icons';
import { ChipRow } from './ChipRow';

interface TopicPickerProps {
  /** Пустой массив — выбраны все темы. */
  selected: TopicId[];
  onChange: (topics: TopicId[]) => void;
  showCounts?: boolean;
  showAll?: boolean;
  /** Показывать все темы сеткой с переносом (онбординг, настройки), а не одной прокручиваемой строкой. */
  wrap?: boolean;
  ariaLabel?: string;
}

/**
 * Мульти-выбор тем «галочками».
 * Логика: «Все темы» ([]) → клик по теме сужает выбор до неё; дальше темы
 * отмечаются/снимаются по одной; «Все темы» возвращает полный набор.
 */
export function TopicPicker({
  selected,
  onChange,
  showCounts = true,
  showAll = true,
  wrap = false,
  ariaLabel = 'Темы для изучения',
}: TopicPickerProps) {
  const all = selected.length === 0;
  const active = new Set<TopicId>(all ? TOPICS.map((t) => t.id) : selected);

  const toggle = (id: TopicId) => {
    if (all) {
      onChange([id]);
      return;
    }
    if (active.has(id)) {
      const next = selected.filter((t) => t !== id);
      // Сняли последнюю тему — возвращаемся к «Все темы», чтобы не остаться с пустым выбором.
      onChange(next.length === 0 ? [] : next);
    } else {
      const next = [...selected, id];
      onChange(next.length === TOPICS.length ? [] : next);
    }
  };

  return (
    <ChipRow className={`topic-picker${wrap ? ' topic-picker--wrap' : ''}`} role="group" aria-label={ariaLabel}>
      {showAll && (
        <button
          type="button"
          className={`topic-chip topic-chip--check${all ? ' is-active' : ''}`}
          style={{ '--hue': 262 } as CSSProperties}
          aria-pressed={all}
          onClick={() => onChange([])}
          data-testid="topic-all"
        >
          <span className="chip-box" aria-hidden="true">
            {all && <IconCheck size={11} />}
          </span>
          Все темы
        </button>
      )}
      {TOPICS.map((t) => {
        const on = active.has(t.id);
        return (
          <button
            key={t.id}
            type="button"
            className={`topic-chip topic-chip--check${on ? ' is-active' : ''}`}
            style={{ '--hue': t.hue } as CSSProperties}
            aria-pressed={on}
            onClick={() => toggle(t.id)}
            data-testid={`topic-${t.id}`}
          >
            <span className="chip-box" aria-hidden="true">
              {on && <IconCheck size={11} />}
            </span>
            {t.ru}
            {showCounts && (
              <span className="chip-count num">{TOPIC_STATS[t.id]?.total.toLocaleString('ru-RU') ?? 0}</span>
            )}
          </button>
        );
      })}
    </ChipRow>
  );
}

/** Подпись «Выбрано: 2 темы · 840 слов» для пикеров. */
export function selectedTopicsLabel(selected: TopicId[]): string {
  if (selected.length === 0) {
    const total = TOPICS.reduce((sum, t) => sum + (TOPIC_STATS[t.id]?.total ?? 0), 0);
    return `все ${TOPICS.length} тем · ${total.toLocaleString('ru-RU')} ${pluralWords(total)}`;
  }
  const total = selected.reduce((sum, id) => sum + (TOPIC_STATS[id]?.total ?? 0), 0);
  const n = selected.length;
  return `${n} ${plural(n, 'тема', 'темы', 'тем')} · ${total.toLocaleString('ru-RU')} ${pluralWords(total)}`;
}
