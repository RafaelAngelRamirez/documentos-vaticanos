/**
 * Temporizador de sueño de la lectura en voz alta.
 * Puro: el lector arma el `setTimeout` y lo limpia. Sin UI.
 *
 * Modos: apagado, 10/15/30/45/60 min, o al terminar el párrafo/numeral.
 * Al cumplirse, la sesión pausa con checkpoint. Un timer viejo no dispara.
 */

export const READ_ALOUD_SLEEP_MODES = [
  'off',
  10,
  15,
  30,
  45,
  60,
  'paragraph',
] as const;

export type ReadAloudSleepMode = (typeof READ_ALOUD_SLEEP_MODES)[number];

export function normalizeSleepMode(raw: unknown): ReadAloudSleepMode {
  if (raw === 'paragraph' || raw === 'off') return raw;
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (n === 10 || n === 15 || n === 30 || n === 45 || n === 60) return n;
  return 'off';
}

export function nextSleepMode(mode: unknown): ReadAloudSleepMode {
  const current = normalizeSleepMode(mode);
  const i = READ_ALOUD_SLEEP_MODES.indexOf(current);
  return READ_ALOUD_SLEEP_MODES[(i + 1) % READ_ALOUD_SLEEP_MODES.length];
}

export function sleepDurationMs(mode: unknown): number | null {
  const current = normalizeSleepMode(mode);
  if (typeof current !== 'number') return null;
  return current * 60 * 1000;
}

export function sleepStopsAfterParagraph(mode: unknown): boolean {
  return normalizeSleepMode(mode) === 'paragraph';
}

export interface SleepTimerHandle {
  id: number;
  mode: ReadAloudSleepMode;
}

/**
 * Decide si un disparo sigue vigente.
 * `liveId` es el id del timer actual; uno anterior se ignora.
 */
export function sleepFireIsCurrent(opts: {
  liveId: number;
  firedId: number;
  mode: unknown;
  phase: string;
}): boolean {
  if (opts.firedId !== opts.liveId) return false;
  if (opts.phase !== 'playing') return false;
  return sleepDurationMs(opts.mode) != null;
}

/** Tras un párrafo, el modo `paragraph` pide pausa en vez de avanzar. */
export function sleepPauseAfterUtterance(opts: {
  mode: unknown;
  finished: boolean;
  phase: string;
}): boolean {
  return (
    opts.finished &&
    opts.phase === 'playing' &&
    sleepStopsAfterParagraph(opts.mode)
  );
}

export function sleepPillLabel(mode: unknown, idleLabel: string): string {
  const current = normalizeSleepMode(mode);
  if (current === 'off') return idleLabel;
  if (current === 'paragraph') return '¶';
  return `${current}m`;
}
