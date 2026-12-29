import { describe, expect, it } from 'vitest';
import { XP_LEVELS, levelForXp } from './level';

describe('level: XP_LEVELS', () => {
  it('7 уровней, первый с 0 XP, пороги строго растут, названия не пустые', () => {
    expect(XP_LEVELS).toHaveLength(7);
    expect(XP_LEVELS[0]).toEqual({ title: 'Новичок', minXp: 0 });

    for (let i = 1; i < XP_LEVELS.length; i++) {
      expect(XP_LEVELS[i].minXp).toBeGreaterThan(XP_LEVELS[i - 1].minXp);
    }
    for (const level of XP_LEVELS) {
      expect(level.title.trim().length).toBeGreaterThan(0);
      expect(Number.isInteger(level.minXp)).toBe(true);
    }
  });

  it('названия рангов идут в ожидаемом порядке', () => {
    expect(XP_LEVELS.map((level) => level.title)).toEqual([
      'Новичок',
      'Ученик',
      'Практик',
      'Знаток',
      'Эксперт',
      'Мастер',
      'Гуру',
    ]);
  });
});

describe('level: levelForXp — границы и прогресс', () => {
  it('0 XP — первый уровень, прогресс 0', () => {
    expect(levelForXp(0)).toEqual({
      number: 1,
      title: 'Новичок',
      minXp: 0,
      nextXp: 150,
      progress: 0,
      toNext: 150,
    });
  });

  it('каждый порог открывает свой уровень', () => {
    for (let i = 0; i < XP_LEVELS.length; i++) {
      const level = XP_LEVELS[i];
      const next = XP_LEVELS[i + 1];
      const info = levelForXp(level.minXp);

      expect(info.number).toBe(i + 1);
      expect(info.title).toBe(level.title);
      expect(info.minXp).toBe(level.minXp);

      if (next === undefined) {
        // Максимум: прогресс завершён, следующего порога нет.
        expect(info.nextXp).toBeNull();
        expect(info.progress).toBe(1);
        expect(info.toNext).toBe(0);
      } else {
        // На пороге нового уровня прогресс обнуляется, до следующего — полный разрыв.
        expect(info.nextXp).toBe(next.minXp);
        expect(info.progress).toBe(0);
        expect(info.toNext).toBe(next.minXp - level.minXp);
      }
    }
  });

  it('за 1 XP до порога — предыдущий уровень, toNext = 1', () => {
    for (let i = 1; i < XP_LEVELS.length; i++) {
      const prev = XP_LEVELS[i - 1];
      const curr = XP_LEVELS[i];
      const info = levelForXp(curr.minXp - 1);

      expect(info.number).toBe(i);
      expect(info.title).toBe(prev.title);
      expect(info.minXp).toBe(prev.minXp);
      expect(info.nextXp).toBe(curr.minXp);
      expect(info.toNext).toBe(1);
      expect(info.progress).toBeCloseTo((curr.minXp - 1 - prev.minXp) / (curr.minXp - prev.minXp), 10);
      expect(info.progress).toBeLessThan(1);
    }
  });

  it('середина уровня даёт прогресс 0.5', () => {
    expect(levelForXp(75)).toEqual({
      number: 1,
      title: 'Новичок',
      minXp: 0,
      nextXp: 150,
      progress: 0.5,
      toNext: 75,
    });
    expect(levelForXp(275)).toEqual({
      number: 2,
      title: 'Ученик',
      minXp: 150,
      nextXp: 400,
      progress: 0.5,
      toNext: 125,
    });
  });

  it('прогресс внутри произвольного уровня считается от его порога', () => {
    // 3-й уровень: 400..900, середина — 650.
    const mid = levelForXp(650);
    expect(mid.number).toBe(3);
    expect(mid.title).toBe('Практик');
    expect(mid.progress).toBeCloseTo(0.5, 10);
    expect(mid.toNext).toBe(250);

    // 5-й уровень: 1800..3200, четверть — 2150.
    const quarter = levelForXp(2150);
    expect(quarter.number).toBe(5);
    expect(quarter.title).toBe('Эксперт');
    expect(quarter.progress).toBeCloseTo(0.25, 10);
    expect(quarter.toNext).toBe(1050);

    // 6-й уровень: 3200..5500.
    const sixth = levelForXp(4350);
    expect(sixth.number).toBe(6);
    expect(sixth.title).toBe('Мастер');
    expect(sixth.progress).toBeCloseTo(0.5, 10);
    expect(sixth.toNext).toBe(1150);
  });

  it('максимальный уровень: 5500 XP и выше', () => {
    for (const xp of [5500, 5501, 10_000, 1_000_000, Number.POSITIVE_INFINITY]) {
      expect(levelForXp(xp)).toEqual({
        number: 7,
        title: 'Гуру',
        minXp: 5500,
        nextXp: null,
        progress: 1,
        toNext: 0,
      });
    }
  });

  it('отрицательный, NaN и -Infinity XP дают первый уровень с progress 0', () => {
    for (const xp of [-1, -150, -10_000, Number.NaN, Number.NEGATIVE_INFINITY]) {
      expect(levelForXp(xp)).toEqual({
        number: 1,
        title: 'Новичок',
        minXp: 0,
        nextXp: 150,
        progress: 0,
        toNext: 150,
      });
    }
  });

  it('инварианты по всему диапазону XP от 0 до 6000', () => {
    const lastIndex = XP_LEVELS.length - 1;

    for (let xp = 0; xp <= 6000; xp += 25) {
      const info = levelForXp(xp);

      const expectedIndex = XP_LEVELS.reduce(
        (acc, level, i) => (xp >= level.minXp ? i : acc),
        0,
      );
      expect(info.number).toBe(expectedIndex + 1);
      expect(info.title).toBe(XP_LEVELS[expectedIndex].title);
      expect(info.minXp).toBe(XP_LEVELS[expectedIndex].minXp);
      expect(info.progress).toBeGreaterThanOrEqual(0);
      expect(info.progress).toBeLessThanOrEqual(1);
      expect(info.toNext).toBeGreaterThanOrEqual(0);

      if (expectedIndex === lastIndex) {
        expect(info.nextXp).toBeNull();
        expect(info.progress).toBe(1);
        expect(info.toNext).toBe(0);
      } else {
        const nextXp = XP_LEVELS[expectedIndex + 1].minXp;
        expect(info.nextXp).toBe(nextXp);
        expect(info.toNext).toBe(nextXp - xp);
        expect(xp + info.toNext).toBe(info.nextXp);
        expect(info.toNext).toBeGreaterThan(0);
        expect(info.progress).toBeCloseTo(
          (xp - info.minXp) / (nextXp - info.minXp),
          10,
        );
        expect(info.progress).toBeLessThan(1);
      }
    }
  });
});
