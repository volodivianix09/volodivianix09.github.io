/**
 * Тактильная и звуковая обратная связь. Никаких внешних файлов и библиотек:
 * короткие мягкие тона синтезируются через Web Audio API, вибрация — через navigator.vibrate.
 * Любая ошибка окружения глушится: учёба не должна зависеть от звука.
 */

export type FeedbackTone = 'correct' | 'wrong' | 'levelup';

let audioCtx: AudioContext | null = null;

function ctx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const Ctor =
      window.AudioContext ??
      (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!audioCtx) audioCtx = new Ctor();
    if (audioCtx.state === 'suspended') void audioCtx.resume();
    return audioCtx;
  } catch {
    return null;
  }
}

function note(ac: AudioContext, freq: number, start: number, dur: number, gainValue: number, type: OscillatorType) {
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ac.currentTime + start);
  gain.gain.setValueAtTime(0.0001, ac.currentTime + start);
  gain.gain.exponentialRampToValueAtTime(gainValue, ac.currentTime + start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + start + dur);
  osc.connect(gain).connect(ac.destination);
  osc.start(ac.currentTime + start);
  osc.stop(ac.currentTime + start + dur + 0.03);
}

export function playFeedback(kind: FeedbackTone, enabled: boolean): void {
  if (!enabled) return;
  try {
    const ac = ctx();
    if (!ac) return;
    if (kind === 'correct') {
      note(ac, 587.33, 0, 0.16, 0.05, 'sine');
      note(ac, 880, 0.075, 0.2, 0.045, 'sine');
    } else if (kind === 'wrong') {
      note(ac, 220, 0, 0.18, 0.05, 'sine');
      note(ac, 174.61, 0.09, 0.22, 0.045, 'sine');
    } else {
      note(ac, 523.25, 0, 0.18, 0.05, 'triangle');
      note(ac, 659.25, 0.09, 0.2, 0.05, 'triangle');
      note(ac, 783.99, 0.18, 0.32, 0.05, 'triangle');
    }
  } catch {
    /* без звука */
  }
}

export function vibrate(pattern: number | number[], enabled: boolean): void {
  if (!enabled) return;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(pattern);
  } catch {
    /* без вибрации */
  }
}
