/**
 * Уровни опыта: пороги XP, названия рангов и прогресс внутри текущего уровня.
 * Все функции чистые: входные данные не мутируются.
 */

export interface LevelInfo {
  /** Номер уровня с 1. */
  number: number;
  /** Название ранга на русском (например: Новичок, Ученик, Практик, Знаток, Эксперт, Мастер, Гуру). */
  title: string;
  /** Сколько XP нужно для этого уровня. */
  minXp: number;
  /** Сколько XP нужно для следующего уровня (null на максимуме). */
  nextXp: number | null;
  /** Доля прогресса 0..1 внутри текущего уровня (на максимуме — 1). */
  progress: number;
  /** Сколько XP осталось до следующего уровня (0 на максимуме). */
  toNext: number;
}

/** Пороги уровней по возрастанию minXp. Первый уровень всегда начинается с 0 XP. */
export const XP_LEVELS: readonly { title: string; minXp: number }[] = [
  { title: 'Новичок', minXp: 0 },
  { title: 'Ученик', minXp: 150 },
  { title: 'Практик', minXp: 400 },
  { title: 'Знаток', minXp: 900 },
  { title: 'Эксперт', minXp: 1800 },
  { title: 'Мастер', minXp: 3200 },
  { title: 'Гуру', minXp: 5500 },
];

/**
 * Приводит XP к безопасному значению: NaN и отрицательные числа считаются нулём,
 * положительная бесконечность остаётся (она соответствует максимальному уровню).
 */
function normalizeXp(xp: number): number {
  if (Number.isNaN(xp)) return 0;
  return xp > 0 ? xp : 0;
}

/** Возвращает уровень, ранг и прогресс для заданного количества XP. */
export function levelForXp(xp: number): LevelInfo {
  const safeXp = normalizeXp(xp);

  // Ищем последний уровень, порог которого уже достигнут.
  let index = 0;
  for (let i = XP_LEVELS.length - 1; i >= 0; i--) {
    const level = XP_LEVELS[i];
    if (level !== undefined && safeXp >= level.minXp) {
      index = i;
      break;
    }
  }

  const current = XP_LEVELS[index] ?? { title: '', minXp: 0 };
  const next = XP_LEVELS[index + 1];

  // Максимальный уровень: дальше расти некуда.
  if (next === undefined) {
    return {
      number: index + 1,
      title: current.title,
      minXp: current.minXp,
      nextXp: null,
      progress: 1,
      toNext: 0,
    };
  }

  const span = next.minXp - current.minXp;
  const rawProgress = span > 0 ? (safeXp - current.minXp) / span : 1;

  return {
    number: index + 1,
    title: current.title,
    minXp: current.minXp,
    nextXp: next.minXp,
    progress: Math.min(1, Math.max(0, rawProgress)),
    toNext: Math.max(0, next.minXp - safeXp),
  };
}
