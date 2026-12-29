/**
 * Карточка прогресса Lexi для шаринга в соцсети и мессенджеры.
 *
 * Чистые хелперы (formatShareStats, shareText, pluralRu, groupNumber) не трогают DOM
 * и покрыты тестами. renderShareCard рисует вертикальную карточку 1080×1350 на canvas
 * в фирменной палитре Lexi, а shareOrDownloadPng отдаёт готовый PNG через Web Share API
 * или обычное скачивание. В среде без DOM/canvas функции не бросают исключений.
 */

/** Размеры карточки: 4:5 — оптимально для лент соцсетей. */
export const SHARE_CARD_WIDTH = 1080;
export const SHARE_CARD_HEIGHT = 1350;

/** Размер словаря Lexi — запасной ориентир, если totalWords не передан или равен нулю. */
export const SHARE_TOTAL_WORDS = 5040;

export interface ShareCardData {
  levelTitle: string;
  levelNumber: number;
  xp: number;
  mastered: number;
  learning: number;
  streak: number;
  accuracy: number; // 0..1
  totalWords: number;
  /** Ключ дня YYYY-MM-DD или дата для подписи. */
  dateLabel: string;
}

/** Нормализованные и отформатированные данные карточки (чистый view-model). */
export interface FormattedShareStats {
  levelNumber: number;
  levelTitle: string;
  xp: number;
  xpLabel: string;
  mastered: number;
  masteredLabel: string;
  learning: number;
  learningLabel: string;
  streak: number;
  streakLabel: string;
  accuracy: number;
  accuracyPercent: number;
  accuracyLabel: string;
  totalWords: number;
  /** Доля освоенных слов словаря, 0..1. */
  progress: number;
  progressPercent: number;
  progressLabel: string;
  dateLabel: string;
  /** Ни одного освоенного слова — карточка «Начало пути». */
  isStart: boolean;
}

export type ShareOutcome = 'shared' | 'downloaded' | 'failed';

/* ------------------------------------------------------------------ */
/* Чистые хелперы                                                      */
/* ------------------------------------------------------------------ */

/** Неотрицательное целое число; мусор (NaN, Infinity, строки) превращается в 0. */
function toCount(value: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(value)));
}

/** Конечное число или 0 для любого нечислового мусора. */
function toFinite(value: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Убирает эмодзи и лишние пробелы: подпись всегда остаётся одной чистой строкой
 * (переносы строк в названии уровня или дате не ломают вёрстку и текст шаринга).
 */
function sanitizeText(value: string): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Русское склонение после числа: pluralRu(2, 'слово', 'слова', 'слов') → 'слова'.
 * Учитывает исключение 11–14 и нули («0 слов», «21 слово»).
 */
export function pluralRu(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.trunc(toFinite(n)));
  const mod100 = abs % 100;
  const mod10 = abs % 10;
  if (mod100 >= 11 && mod100 <= 14) return many;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

/** Целое с разделителями разрядов неразрывным пробелом: 5040 → «5 040». */
export function groupNumber(value: number): string {
  return String(toCount(value)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
}

/** Приводит сырые данные к безопасным числам, подписям и долям. */
export function formatShareStats(data: ShareCardData): FormattedShareStats {
  const levelNumber = Math.max(1, toCount(data.levelNumber));
  const mastered = toCount(data.mastered);
  const learning = toCount(data.learning);
  const streak = toCount(data.streak);
  const xp = toCount(data.xp);
  const accuracy = clamp(toFinite(data.accuracy), 0, 1);
  const accuracyPercent = Math.round(accuracy * 100);

  const rawTotal = toCount(data.totalWords);
  const totalWords = rawTotal > 0 ? rawTotal : SHARE_TOTAL_WORDS;
  const progress = clamp(mastered / totalWords, 0, 1);
  const progressPercent = Math.round(progress * 100);
  const isStart = mastered === 0;

  const rawTitle = sanitizeText(data.levelTitle);
  const levelTitle =
    rawTitle.length > 0 ? rawTitle : isStart ? 'Начало пути' : `Уровень ${levelNumber}`;

  return {
    levelNumber,
    levelTitle,
    xp,
    xpLabel: groupNumber(xp),
    mastered,
    masteredLabel: `${groupNumber(mastered)} ${pluralRu(mastered, 'слово', 'слова', 'слов')}`,
    learning,
    learningLabel: `${groupNumber(learning)} ${pluralRu(learning, 'слово', 'слова', 'слов')}`,
    streak,
    streakLabel: `${groupNumber(streak)} ${pluralRu(streak, 'день', 'дня', 'дней')}`,
    accuracy,
    accuracyPercent,
    accuracyLabel: `${accuracyPercent}%`,
    totalWords,
    progress,
    progressPercent,
    progressLabel: `${groupNumber(mastered)} из ${groupNumber(totalWords)}`,
    dateLabel: sanitizeText(data.dateLabel),
    isStart,
  };
}

/** Чистый текст для Web Share / подписи: ровно две строки, без эмодзи. */
export function shareText(data: ShareCardData): string {
  const s = formatShareStats(data);
  const plainLevel = `Уровень ${s.levelNumber}`;
  const head =
    s.levelTitle === plainLevel
      ? `Lexi · ${plainLevel}`
      : `Lexi · ${plainLevel} «${s.levelTitle}»`;
  const tail =
    `Освоено ${s.masteredLabel} из ${groupNumber(s.totalWords)}` +
    ` · серия ${s.streakLabel} · точность ${s.accuracyLabel}`;
  return `${head}\n${tail}`;
}

/* ------------------------------------------------------------------ */
/* Рисование карточки                                                  */
/* ------------------------------------------------------------------ */

// Палитра из src/styles/tokens.css (тёмная тема + «бумага» карточки).
const COLORS = {
  bg: '#0d1020',
  paperTop: '#fffdf8',
  paperBottom: '#f8f3ea',
  paperLine: 'rgba(23, 24, 43, 0.08)',
  ink: '#17182b',
  ink2: '#53566f',
  ink3: '#6a6d83',
  line: 'rgba(23, 24, 43, 0.10)',
  cream: '#fcfaf5',
  creamMuted: '#a9aecb',
  accent: '#5146e5',
  accent2: '#8f88ff',
  accent3: '#b78cff',
  mint: '#3bd6a6',
  track: '#ebe5d9',
} as const;

// Системные fallback-шрифты: без загрузки сторонних шрифтов и картинок.
const FONT_UI =
  "'Onest Variable', 'Onest', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const FONT_DISPLAY = "'Fraunces Variable', 'Fraunces', Georgia, 'Times New Roman', serif";

const W = SHARE_CARD_WIDTH;
const H = SHARE_CARD_HEIGHT;

// «Бумажная» панель внутри тёмного фона.
const PANEL_X = 72;
const PANEL_Y = 288;
const PANEL_W = W - PANEL_X * 2;
const PANEL_H = 904;
const PANEL_R = 52;
const PAD_X = 64;
const INNER_L = PANEL_X + PAD_X;
const INNER_R = PANEL_X + PANEL_W - PAD_X;
const INNER_W = INNER_R - INNER_L;

/** Безопасно задаёт межбуквенный интервал: в старых движках свойства может не быть. */
function setTracking(ctx: CanvasRenderingContext2D, value: string): void {
  if ('letterSpacing' in ctx) ctx.letterSpacing = value;
}

/** Скруглённый прямоугольник через пути — работает везде, где есть canvas 2D. */
function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Подбирает размер шрифта, чтобы строка уместилась в maxWidth (не меньше minSize). */
function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: string,
  family: string,
  startSize: number,
  minSize: number,
  maxWidth: number,
): number {
  ctx.font = `${weight} ${startSize}px ${family}`;
  const width = ctx.measureText(text).width;
  if (!Number.isFinite(width) || width <= 0 || width <= maxWidth) return startSize;
  const fitted = Math.floor((startSize * maxWidth) / width);
  return Math.max(minSize, Math.min(startSize, fitted));
}

/** Обрезает строку многоточием по фактической ширине в canvas. */
function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (!text) return '';
  const full = ctx.measureText(text).width;
  if (!Number.isFinite(full) || full <= maxWidth) return text;
  const chars = Array.from(text);
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = chars.slice(0, mid).join('').trimEnd() + '…';
    if (ctx.measureText(candidate).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  if (lo <= 0) return '…';
  return chars.slice(0, lo).join('').trimEnd() + '…';
}

/** Тёмно-синий фон с мягкими цветными свечениями по углам. */
function drawBackground(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, H);

  const glows: ReadonlyArray<{ x: number; y: number; r: number; color: string; alpha: number }> = [
    { x: 900, y: 70, r: 720, color: '124, 77, 255', alpha: 0.46 },
    { x: 50, y: 190, r: 560, color: '143, 136, 255', alpha: 0.22 },
    { x: 100, y: 1320, r: 470, color: '59, 214, 166', alpha: 0.2 },
    { x: 1040, y: 1330, r: 470, color: '255, 129, 120', alpha: 0.16 },
  ];
  for (const glow of glows) {
    const gradient = ctx.createRadialGradient(glow.x, glow.y, 0, glow.x, glow.y, glow.r);
    gradient.addColorStop(0, `rgba(${glow.color}, ${glow.alpha})`);
    gradient.addColorStop(1, `rgba(${glow.color}, 0)`);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}

/** Шапка на тёмном фоне: крупный логотип «Lexi.» и пилюля направления. */
function drawHeader(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  setTracking(ctx, '-3px');
  ctx.font = `700 136px ${FONT_DISPLAY}`;
  ctx.fillStyle = COLORS.cream;
  ctx.fillText('Lexi', 92, 214);
  const brandWidth = ctx.measureText('Lexi').width;
  // Лиловый апостроф-точка — фирменная деталь логотипа.
  ctx.fillStyle = COLORS.accent2;
  ctx.fillText('.', 92 + brandWidth - 10, 214);
  setTracking(ctx, '0px');

  const pillText = 'RU ↔ EN';
  ctx.font = `600 24px ${FONT_UI}`;
  const textWidth = ctx.measureText(pillText).width;
  const pillW = Math.max(160, Math.ceil(textWidth) + 56);
  const pillH = 56;
  const pillX = W - 96 - pillW;
  const pillY = 92;
  roundRectPath(ctx, pillX, pillY, pillW, pillH, pillH / 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.20)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#ded9ff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(pillText, pillX + pillW / 2, pillY + pillH / 2 + 2);
  ctx.restore();
}

/** Кремовая панель: ранг, освоенные слова, три показателя и прогресс словаря. */
function drawPanel(ctx: CanvasRenderingContext2D, s: FormattedShareStats): void {
  // Тень и заливка «бумаги».
  ctx.save();
  roundRectPath(ctx, PANEL_X, PANEL_Y, PANEL_W, PANEL_H, PANEL_R);
  ctx.shadowColor = 'rgba(4, 5, 18, 0.55)';
  ctx.shadowBlur = 70;
  ctx.shadowOffsetY = 34;
  const paper = ctx.createLinearGradient(0, PANEL_Y, 0, PANEL_Y + PANEL_H);
  paper.addColorStop(0, COLORS.paperTop);
  paper.addColorStop(1, COLORS.paperBottom);
  ctx.fillStyle = paper;
  ctx.fill();
  ctx.restore();

  // Мягкие блики внутри панели (обрезаны по скруглённому контуру).
  ctx.save();
  roundRectPath(ctx, PANEL_X, PANEL_Y, PANEL_W, PANEL_H, PANEL_R);
  ctx.clip();
  const lilacGlow = ctx.createRadialGradient(990, 300, 0, 990, 300, 430);
  lilacGlow.addColorStop(0, 'rgba(124, 77, 255, 0.13)');
  lilacGlow.addColorStop(1, 'rgba(124, 77, 255, 0)');
  ctx.fillStyle = lilacGlow;
  ctx.fillRect(PANEL_X, PANEL_Y, PANEL_W, PANEL_H);

  const mintGlow = ctx.createRadialGradient(
    PANEL_X,
    PANEL_Y + PANEL_H,
    0,
    PANEL_X,
    PANEL_Y + PANEL_H,
    480,
  );
  mintGlow.addColorStop(0, 'rgba(59, 214, 166, 0.10)');
  mintGlow.addColorStop(1, 'rgba(59, 214, 166, 0)');
  ctx.fillStyle = mintGlow;
  ctx.fillRect(PANEL_X, PANEL_Y, PANEL_W, PANEL_H);
  ctx.restore();

  // Тонкая обводка панели.
  ctx.save();
  roundRectPath(ctx, PANEL_X + 1, PANEL_Y + 1, PANEL_W - 2, PANEL_H - 2, PANEL_R - 1);
  ctx.strokeStyle = COLORS.paperLine;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  // Акцентная черта и мятная точка над рангом.
  const ruleGradient = ctx.createLinearGradient(INNER_L, 0, INNER_L + 72, 0);
  ruleGradient.addColorStop(0, COLORS.accent);
  ruleGradient.addColorStop(1, COLORS.accent2);
  roundRectPath(ctx, INNER_L, 356, 72, 8, 4);
  ctx.fillStyle = ruleGradient;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(INNER_L + 94, 360, 5, 0, Math.PI * 2);
  ctx.fillStyle = COLORS.mint;
  ctx.fill();

  // Ранг и уровень.
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = COLORS.accent;
  ctx.font = `700 26px ${FONT_UI}`;
  setTracking(ctx, '4px');
  ctx.fillText(`УРОВЕНЬ ${s.levelNumber}`, INNER_L, 416);

  setTracking(ctx, '-1px');
  ctx.fillStyle = COLORS.ink;
  const titleSize = fitFontSize(ctx, s.levelTitle, '700', FONT_DISPLAY, 78, 48, INNER_W);
  ctx.font = `700 ${titleSize}px ${FONT_DISPLAY}`;
  ctx.fillText(truncateText(ctx, s.levelTitle, INNER_W), INNER_L - 2, 500);
  setTracking(ctx, '0px');
  ctx.restore();

  // Герой-блок: освоенные слова.
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = COLORS.ink3;
  ctx.font = `700 26px ${FONT_UI}`;
  setTracking(ctx, '4px');
  ctx.fillText('ОСВОЕНО СЛОВ', INNER_L, 588);
  setTracking(ctx, '0px');

  const noteText = `из ${groupNumber(s.totalWords)} ${pluralRu(s.totalWords, 'слова', 'слов', 'слов')}`;
  ctx.font = `500 30px ${FONT_UI}`;
  const noteWidth = ctx.measureText(noteText).width;
  const numberText = groupNumber(s.mastered);
  // Оставляем справа место под точку и подпись «из 5 040 слов».
  const maxNumberWidth = Math.max(120, INNER_W - noteWidth - 52);
  setTracking(ctx, '-2px');
  const numberSize = fitFontSize(ctx, numberText, '700', FONT_DISPLAY, 188, 84, maxNumberWidth);
  ctx.font = `700 ${numberSize}px ${FONT_DISPLAY}`;
  const numberWidth = ctx.measureText(numberText).width;
  ctx.fillStyle = COLORS.ink;
  ctx.fillText(numberText, INNER_L - 4, 748);
  setTracking(ctx, '0px');

  const noteX = INNER_L - 4 + numberWidth + 26;
  ctx.beginPath();
  ctx.arc(noteX + 5, 737, 5, 0, Math.PI * 2);
  ctx.fillStyle = COLORS.mint;
  ctx.fill();
  ctx.font = `500 30px ${FONT_UI}`;
  ctx.fillStyle = COLORS.ink2;
  ctx.fillText(noteText, noteX + 24, 748);
  ctx.restore();

  // Три показателя в ряд: серия, точность, XP.
  const columns: ReadonlyArray<{ value: string; caption: string }> = [
    { value: groupNumber(s.streak), caption: 'СЕРИЯ ДНЕЙ' },
    { value: s.accuracyLabel, caption: 'ТОЧНОСТЬ' },
    { value: s.xpLabel, caption: 'ОПЫТ XP' },
  ];
  const columnGap = 32;
  const columnWidth = (INNER_W - columnGap * 2) / 3; // 248

  ctx.save();
  ctx.strokeStyle = COLORS.line;
  ctx.lineWidth = 2;
  for (let i = 1; i < columns.length; i++) {
    const sepX = INNER_L + (columnWidth + columnGap) * i - columnGap / 2;
    ctx.beginPath();
    ctx.moveTo(sepX, 838);
    ctx.lineTo(sepX, 978);
    ctx.stroke();
  }

  columns.forEach((col, index) => {
    const x = INNER_L + (columnWidth + columnGap) * index;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = COLORS.ink;
    setTracking(ctx, '-1px');
    const valueSize = fitFontSize(ctx, col.value, '700', FONT_DISPLAY, 88, 40, columnWidth);
    ctx.font = `700 ${valueSize}px ${FONT_DISPLAY}`;
    ctx.fillText(truncateText(ctx, col.value, columnWidth), x, 910);

    setTracking(ctx, '3px');
    ctx.fillStyle = COLORS.ink3;
    ctx.font = `700 25px ${FONT_UI}`;
    ctx.fillText(truncateText(ctx, col.caption, columnWidth), x, 974);
  });
  setTracking(ctx, '0px');
  ctx.restore();

  // Прогресс-бар до полного словаря.
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = COLORS.ink2;
  ctx.textAlign = 'left';
  ctx.font = `700 25px ${FONT_UI}`;
  setTracking(ctx, '3px');
  ctx.fillText('ПРОГРЕСС СЛОВАРЯ', INNER_L, 1054);

  setTracking(ctx, '0px');
  ctx.font = `600 26px ${FONT_UI}`;
  ctx.textAlign = 'right';
  ctx.fillText(truncateText(ctx, s.progressLabel, INNER_W * 0.5), INNER_R, 1054);

  const barX = INNER_L;
  const barY = 1080;
  const barW = INNER_W;
  const barH = 24;
  const barR = barH / 2;

  roundRectPath(ctx, barX, barY, barW, barH, barR);
  ctx.fillStyle = COLORS.track;
  ctx.fill();

  const filledWidth = s.progress > 0 ? Math.max(barH, barW * s.progress) : 0;
  if (filledWidth > 0) {
    const barGradient = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    barGradient.addColorStop(0, '#4f46e5');
    barGradient.addColorStop(1, COLORS.accent3);
    roundRectPath(ctx, barX, barY, Math.min(barW, filledWidth), barH, barR);
    ctx.fillStyle = barGradient;
    ctx.fill();
  }

  // Белый бегунок на конце полосы; при нуле — стартовая точка у начала пути.
  const knobX = clamp(barX + filledWidth, barX + barR + 2, barX + barW - barR - 2);
  const knobY = barY + barH / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(23, 24, 43, 0.22)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 3;
  ctx.beginPath();
  ctx.arc(knobX, knobY, 13, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  ctx.arc(knobX, knobY, 13, 0, Math.PI * 2);
  ctx.strokeStyle = s.progress > 0 ? 'rgba(79, 70, 229, 0.45)' : 'rgba(23, 24, 43, 0.18)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  // Сноска: сколько слов сейчас в процессе изучения.
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.beginPath();
  ctx.arc(INNER_L + 5, 1145, 5, 0, Math.PI * 2);
  ctx.fillStyle = COLORS.accent2;
  ctx.fill();
  ctx.font = `500 26px ${FONT_UI}`;
  ctx.fillStyle = COLORS.ink3;
  const footnote = `В процессе изучения — ${s.learningLabel}`;
  ctx.fillText(truncateText(ctx, footnote, INNER_W - 24), INNER_L + 24, 1154);
  ctx.restore();
}

/** Подвал на тёмном фоне: подпись бренда и дата. */
function drawFooter(ctx: CanvasRenderingContext2D, s: FormattedShareStats): void {
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = COLORS.cream;
  const tagline = 'Слова, которые остаются';
  const dateWidth = 300;
  const taglineMax = W - 96 * 2 - dateWidth - 24;
  setTracking(ctx, '-0.5px');
  const taglineSize = fitFontSize(ctx, tagline, 'italic 600', FONT_DISPLAY, 44, 32, taglineMax);
  ctx.font = `italic 600 ${taglineSize}px ${FONT_DISPLAY}`;
  ctx.fillText(tagline, 96, 1282);

  if (s.dateLabel.length > 0) {
    setTracking(ctx, '0px');
    ctx.font = `600 26px ${FONT_UI}`;
    ctx.fillStyle = COLORS.creamMuted;
    ctx.textAlign = 'right';
    ctx.fillText(truncateText(ctx, s.dateLabel, dateWidth), W - 96, 1278);
  }
  ctx.restore();
}

function drawShareCard(ctx: CanvasRenderingContext2D, stats: FormattedShareStats): void {
  drawBackground(ctx);
  drawHeader(ctx);
  drawPanel(ctx, stats);
  drawFooter(ctx, stats);
}

/** Страховка на случай, если браузер так и не вызвал callback canvas.toBlob. */
export const SHARE_RENDER_TIMEOUT_MS = 15000;

/** Обещание вокруг canvas.toBlob: callback API, защита от исключений и зависаний. */
function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (blob: Blob | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(blob);
    };
    const timer = setTimeout(() => finish(null), SHARE_RENDER_TIMEOUT_MS);
    try {
      canvas.toBlob((blob) => finish(blob ?? null), 'image/png');
    } catch {
      finish(null);
    }
  });
}

/**
 * Рисует карточку 1080×1350 и возвращает PNG Blob.
 * В SSR/ноде или при любой ошибке рисования возвращает null, не бросая исключений.
 */
export async function renderShareCard(data: ShareCardData): Promise<Blob | null> {
  try {
    if (typeof document === 'undefined') return null;
    const stats = formatShareStats(data);

    const canvas = document.createElement('canvas');
    if (!canvas) return null;
    canvas.width = SHARE_CARD_WIDTH;
    canvas.height = SHARE_CARD_HEIGHT;

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    if (typeof canvas.toBlob !== 'function') return null;

    drawShareCard(ctx, stats);
    return await canvasToPngBlob(canvas);
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Шаринг или скачивание                                               */
/* ------------------------------------------------------------------ */

/** Имя файла без путей и запрещённых символов; всегда оканчивается на .png. */
function sanitizeFileName(fileName: string): string {
  const raw = typeof fileName === 'string' ? fileName : '';
  const cleaned = raw
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/\s*-\s*/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.\-\s]+/, '')
    .replace(/[.\-\s]+$/, '')
    .slice(0, 96)
    .replace(/[.\-\s]+$/, '')
    .replace(/-+\.png$/i, '.png');
  const base = cleaned.length > 0 ? cleaned : 'lexi-card';
  return /\.png$/i.test(base) ? base : `${base}.png`;
}

/** Пользователь закрыл системное окно шаринга (AbortError). */
function isAbortError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  return (error as { name?: unknown }).name === 'AbortError';
}

/** File для Web Share; null, если конструктор недоступен или упал. */
function createShareFile(blob: Blob, fileName: string): File | null {
  if (typeof File === 'undefined') return null;
  try {
    return new File([blob], fileName, { type: 'image/png' });
  } catch {
    return null;
  }
}

/** Скачивание через <a download>; URL освобождается в любом случае. */
function downloadBlob(blob: Blob, fileName: string): ShareOutcome {
  let url: string | null = null;
  try {
    if (
      typeof document === 'undefined' ||
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function'
    ) {
      return 'failed';
    }
    url = URL.createObjectURL(blob);
    if (!url) return 'failed';

    const link = document.createElement('a');
    if (!link) return 'failed';
    link.href = url;
    link.download = fileName;
    link.rel = 'noopener';
    if (link.style) link.style.display = 'none';

    const parent = document.body ?? document.documentElement;
    if (parent && typeof parent.appendChild === 'function') parent.appendChild(link);
    link.click();
    if (typeof link.remove === 'function') link.remove();
    else if (parent && typeof parent.removeChild === 'function') parent.removeChild(link);
    return 'downloaded';
  } catch {
    return 'failed';
  } finally {
    if (url) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ссылку уже могли освободить — это не влияет на результат.
      }
    }
  }
}

/**
 * Пытается отдать PNG через navigator.share({ files }), иначе скачивает через <a download>.
 * Отмена шаринга пользователем (AbortError) → 'failed' без скачивания.
 * Любая другая ошибка шаринга → попытка скачивания. В SSR/тестах не бросает.
 */
export async function shareOrDownloadPng(
  blob: Blob,
  fileName: string,
  text: string,
): Promise<ShareOutcome> {
  const safeName = sanitizeFileName(fileName);
  const caption = typeof text === 'string' ? text : '';

  try {
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    if (nav && typeof nav.share === 'function' && typeof nav.canShare === 'function') {
      const file = createShareFile(blob, safeName);
      let canShareFiles = false;
      if (file) {
        try {
          canShareFiles = Boolean(nav.canShare({ files: [file] }));
        } catch {
          canShareFiles = false;
        }
      }
      if (file && canShareFiles) {
        try {
          // На телефоне системный лист «Поделиться» — штатный сценарий: ждём выбор пользователя.
          // На десктопе, если диалог не отвечает (браузеры без UI), через паузу предлагаем скачивание.
          const sharePromise = nav.share({ files: [file], title: 'Lexi', text: caption }).then(() => 'shared' as const);
          const isTouch =
            typeof window !== 'undefined' &&
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(pointer: coarse)').matches;
          const outcome = isTouch
            ? await sharePromise
            : await Promise.race<ShareOutcome | 'timeout'>([
                sharePromise,
                new Promise<'timeout'>((resolve) => {
                  setTimeout(() => resolve('timeout'), 2500);
                }),
              ]);
          if (outcome === 'shared') return 'shared';
        } catch (error) {
          if (isAbortError(error)) return 'failed';
          // Другая ошибка шаринга (например, NotAllowedError) — пробуем скачать файл.
        }
      }
    }
  } catch {
    // Ошибка подготовки шаринга не должна мешать скачиванию.
  }

  return downloadBlob(blob, safeName);
}
