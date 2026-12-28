/** Русская плюрализация: 1 слово, 2 слова, 5 слов. */
export function plural(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.trunc(n));
  const mod10 = abs % 10;
  const mod100 = abs % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

export const pluralDays = (n: number) => plural(n, 'день', 'дня', 'дней');
export const pluralWords = (n: number) => plural(n, 'слово', 'слова', 'слов');
export const pluralMinutes = (n: number) => plural(n, 'минута', 'минуты', 'минут');
export const pluralCards = (n: number) => plural(n, 'карточка', 'карточки', 'карточек');

export function formatXp(n: number): string {
  return String(Math.max(0, Math.round(n)));
}
