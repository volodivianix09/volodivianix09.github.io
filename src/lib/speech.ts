/**
 * Озвучка английских слов через Web Speech API.
 * Молча деградирует в Node/SSR и при запрете или отсутствии синтеза речи.
 */

const DEFAULT_RATE = 0.92;
const SPEECH_LANG = 'en-US';

/** Подсказки имён голосов в порядке предпочтения. */
const PREFERRED_VOICE_HINTS = [
  'Google US English',
  'Samantha',
  'Daniel',
  'Microsoft Aria',
  'Microsoft Guy',
  'Microsoft Jenny',
];

const ENGLISH_LANG_RE = /^en[-_]/i;
const US_LANG_RE = /^en[-_]us\b/i;
const GB_LANG_RE = /^en[-_]gb\b/i;

/** Доступен ли синтез речи в текущем окружении. */
export function speechAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    window.speechSynthesis !== undefined &&
    window.speechSynthesis !== null &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

function pickVoice(voices: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined {
  if (!Array.isArray(voices) || voices.length === 0) return undefined;

  const voiceName = (voice: SpeechSynthesisVoice): string =>
    typeof voice.name === 'string' ? voice.name : '';
  const voiceLang = (voice: SpeechSynthesisVoice): string =>
    typeof voice.lang === 'string' ? voice.lang : '';
  const isEnglish = (voice: SpeechSynthesisVoice): boolean => ENGLISH_LANG_RE.test(voiceLang(voice));

  // 1. Известные английские голоса по имени (язык либо английский, либо не указан).
  for (const hint of PREFERRED_VOICE_HINTS) {
    const hinted = voices.find(
      (voice) =>
        voice !== undefined &&
        voice !== null &&
        voiceName(voice).toLowerCase().includes(hint.toLowerCase()) &&
        (isEnglish(voice) || voiceLang(voice) === ''),
    );
    if (hinted) return hinted;
  }

  // 2. Любой английский голос: сначала en-US, затем en-GB, затем остальные en-*.
  return (
    voices.find((voice) => voice && US_LANG_RE.test(voiceLang(voice))) ??
    voices.find((voice) => voice && GB_LANG_RE.test(voiceLang(voice))) ??
    voices.find((voice) => voice && isEnglish(voice))
  );
}

/**
 * Произносит текст по-английски. Отменяет предыдущую озвучку.
 * Возвращает true, если речь запущена; false — если синтез недоступен или произошла ошибка.
 */
export function speak(text: string, opts?: { rate?: number }): boolean {
  try {
    if (!speechAvailable()) return false;
    if (typeof text !== 'string' || text.trim() === '') return false;

    const synth = window.speechSynthesis;
    if (typeof synth.cancel === 'function') synth.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = SPEECH_LANG;
    const rate = opts?.rate;
    utterance.rate = typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? rate : DEFAULT_RATE;

    let voices: SpeechSynthesisVoice[] = [];
    try {
      voices = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
    } catch {
      voices = [];
    }
    const voice = pickVoice(voices);
    if (voice) utterance.voice = voice;

    synth.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

/** Останавливает текущую озвучку, если она доступна. Никогда не бросает исключений. */
export function stopSpeaking(): void {
  try {
    if (typeof window === 'undefined') return;
    const synth = window.speechSynthesis;
    if (synth && typeof synth.cancel === 'function') synth.cancel();
  } catch {
    // Озвучка недоступна — молча игнорируем.
  }
}
