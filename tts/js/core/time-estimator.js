// Estimasi durasi bacaan. speechSynthesis tidak memberi durasi asli, jadi total
// dan sisa waktu WAJIB memakai rumus yang sama di sini agar tidak pernah
// menghasilkan dua perkiraan yang berbeda.
export const DEFAULT_CHARS_PER_SECOND = 14; // perkiraan karakter/detik pada 1x
export const EMPTY_TIME_TEXT = '--:-- / --:--';
export const TIME_ARIA_LABEL = 'Sisa waktu / total waktu (perkiraan)';

function safeRate(rate) {
  const value = Number(rate);
  return Number.isFinite(value) && value > 0 ? value : 1;
}

/**
 * Perkiraan detik yang dibutuhkan untuk membaca chunk mulai `fromIndex`.
 * fromIndex 0 = total durasi, fromIndex idx = sisa durasi.
 */
export function estimateSeconds(queue, fromIndex = 0, rate = 1, charsPerSecond = DEFAULT_CHARS_PER_SECOND) {
  if (!Array.isArray(queue) || queue.length === 0) return 0;
  const cps = Number.isFinite(Number(charsPerSecond)) && Number(charsPerSecond) > 0
    ? Number(charsPerSecond)
    : DEFAULT_CHARS_PER_SECOND;
  const start = Math.min(Math.max(0, Math.floor(Number(fromIndex) || 0)), queue.length);
  let chars = 0;
  for (let index = start; index < queue.length; index += 1) {
    const text = queue[index] && typeof queue[index].text === 'string' ? queue[index].text : '';
    chars += text.length;
  }
  return chars / (cps * safeRate(rate));
}

/** Sisa waktu tidak boleh negatif dan tidak boleh melebihi total. */
export function clampRemaining(remaining, total) {
  const max = Number(total) > 0 ? Number(total) : 0;
  const value = Number(remaining);
  return Math.min(max, Math.max(0, Number.isFinite(value) ? value : 0));
}

/** mm:ss, atau h:mm:ss bila lebih dari satu jam. Tanpa tanda minus. */
export function formatClock(seconds) {
  const total = Math.max(0, Math.ceil(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hours > 0 ? hours + ':' + mm + ':' + ss : mm + ':' + ss;
}

/** Label "sisa / total" beserta aria-label-nya. */
export function describeTime(remaining, total, hasContent, ariaLabel = TIME_ARIA_LABEL) {
  if (!hasContent) return { text: EMPTY_TIME_TEXT, ariaLabel };
  const safeTotal = Math.max(0, Number(total) || 0);
  const text = formatClock(clampRemaining(remaining, safeTotal)) + ' / ' + formatClock(safeTotal);
  return { text, ariaLabel: ariaLabel + ': ' + text };
}
