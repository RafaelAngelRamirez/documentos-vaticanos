/**
 * Seguir el párrafo y la oración de la lectura en voz alta.
 * Puro: no toca el DOM ni el corpus. El resalte visual usa estos rangos.
 *
 * El auto-scroll no pelea con el desplazamiento manual: si la persona
 * se aleja, `follow` queda en falso hasta que el párrafo activo vuelve
 * a la vista o se pulsa play / anterior / siguiente.
 */

export interface SentenceSpan {
  start: number;
  end: number;
  text: string;
}

const SENTENCE_END = /[.!?…]+(?:["»”']+)?(?=\s|$)/g;

/**
 * Parte un párrafo en oraciones. Si no hay corte fiable, devuelve
 * una sola oración con el texto entero (el resalte queda en el párrafo).
 */
export function splitSpeechSentences(text: string): SentenceSpan[] {
  const src = String(text ?? '');
  if (!src.trim()) return [];
  const spans: SentenceSpan[] = [];
  let cursor = 0;
  SENTENCE_END.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SENTENCE_END.exec(src))) {
    const end = match.index + match[0].length;
    const slice = src.slice(cursor, end).trim();
    if (slice) {
      const start = src.indexOf(slice, cursor);
      spans.push({ start, end: start + slice.length, text: slice });
    }
    cursor = end;
  }
  const tail = src.slice(cursor).trim();
  if (tail) {
    const start = src.indexOf(tail, cursor);
    spans.push({ start, end: start + tail.length, text: tail });
  }
  if (spans.length === 0) {
    return [{ start: 0, end: src.length, text: src }];
  }
  return spans;
}

/** Índice de la oración que contiene `charIndex`. */
export function sentenceIndexAtChar(
  sentences: readonly SentenceSpan[],
  charIndex: number,
): number {
  if (!sentences.length) return 0;
  const i = Number.isFinite(charIndex) ? Math.max(0, Math.floor(charIndex)) : 0;
  for (let s = 0; s < sentences.length; s++) {
    if (i < sentences[s].end) return s;
  }
  return sentences.length - 1;
}

/**
 * ¿La división permite resaltar la oración?
 * Hace falta más de una oración y que ninguna se coma casi todo el párrafo.
 */
export function sentenceHighlightAllowed(
  sentences: readonly SentenceSpan[],
  paragraphLength: number,
): boolean {
  if (sentences.length < 2) return false;
  if (!Number.isFinite(paragraphLength) || paragraphLength <= 0) return false;
  return sentences.every((s) => s.end - s.start < paragraphLength);
}

export interface FollowScrollState {
  follow: boolean;
  userAway: boolean;
}

export function initialFollowScroll(): FollowScrollState {
  return { follow: true, userAway: false };
}

/** Play, anterior o siguiente reanudan el seguimiento. */
export function followAfterTransport(): FollowScrollState {
  return { follow: true, userAway: false };
}

/**
 * Scroll manual: si el párrafo activo ya no está a la vista, se suelta
 * el seguimiento. Un scroll programático (`fromNarrator`) no cuenta.
 */
export function followAfterScroll(opts: {
  state: FollowScrollState;
  fromNarrator: boolean;
  activeVisible: boolean;
}): FollowScrollState {
  if (opts.fromNarrator) return opts.state;
  if (opts.activeVisible) {
    return { follow: true, userAway: false };
  }
  return { follow: false, userAway: true };
}

/** ¿Hay que desplazar el párrafo al centro? */
export function shouldAutoScroll(opts: {
  follow: boolean;
  planFollow: boolean;
  screenOff: boolean;
}): boolean {
  return opts.follow && opts.planFollow && !opts.screenOff;
}
