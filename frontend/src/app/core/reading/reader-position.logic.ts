/**
 * Posición del lector: la etiqueta que ya muestra el párrafo visible.
 * Las unidades vacías del pack no son un lugar de lectura.
 * El texto del corpus no se edita.
 */

import {
  unitDisplayLabel,
  type TocUnit,
} from '../../services/document-toc.logic';

export function unitHasReadableBody(
  unit: { contenido?: string | null } | null | undefined,
): boolean {
  return String(unit?.contenido ?? '')
    .replace(/\s+/g, ' ')
    .trim().length > 0;
}

/** Índice de la unidad legible más cercana, hacia atrás y luego hacia adelante. */
export function readingAnchorIndex(
  units: Array<TocUnit | null | undefined> | null | undefined,
  index: number,
): number {
  if (!units?.length) return 0;
  const start = Math.min(Math.max(0, index), units.length - 1);
  if (unitHasReadableBody(units[start])) return start;
  for (let i = start - 1; i >= 0; i--) {
    if (unitHasReadableBody(units[i])) return i;
  }
  for (let i = start + 1; i < units.length; i++) {
    if (unitHasReadableBody(units[i])) return i;
  }
  return start;
}

function bibleCiteParts(
  label: string,
): { book: string; chapter: string; verse: string } | null {
  const m = String(label ?? '')
    .trim()
    .match(/^(.+?)\s+(\d+)\s*,\s*(\d+)$/);
  if (!m) return null;
  return { book: m[1], chapter: m[2], verse: m[3] };
}

function isBibleCite(label: string): boolean {
  return bibleCiteParts(label) != null;
}

function ownPlaceLabel(
  unit: TocUnit | null | undefined,
  index: number,
): string {
  if (!unit || !unitHasReadableBody(unit)) return '';
  const label = unitDisplayLabel(unit, index);
  if (isBibleCite(label)) return label;
  const raw = String(unit.consecutivo ?? '').trim();
  if (raw && raw !== 'no-encontrado' && raw !== '0') return label;
  return '';
}

/** Cita o numeral que el pie y la cabecera pueden mostrar. */
export function readerPlaceLabel(
  units: Array<TocUnit | null | undefined> | null | undefined,
  index: number,
): string {
  if (!units?.length) return '';
  const anchor = readingAnchorIndex(units, index);
  const own = ownPlaceLabel(units[anchor], anchor);
  if (own) return own;
  if (units[anchor]?.biblia?.libro) {
    for (let i = anchor; i < units.length; i++) {
      const next = ownPlaceLabel(units[i], i);
      if (next) return next;
    }
  }
  if (unitHasReadableBody(units[anchor])) {
    const text = String(units[anchor]?.contenido ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    if (text) return text.length > 28 ? `${text.slice(0, 27)}…` : text;
  }
  for (let i = anchor - 1; i >= 0; i--) {
    const prev = ownPlaceLabel(units[i], i);
    if (prev) return prev;
  }
  for (let i = anchor + 1; i < units.length; i++) {
    const next = ownPlaceLabel(units[i], i);
    if (next) return next;
  }
  return unitDisplayLabel(units[anchor], anchor);
}

export function formatReaderPosition(
  units: Array<TocUnit | null | undefined> | null | undefined,
  index: number,
  total: number,
): string {
  if (!total) return '';
  const place = readerPlaceLabel(units, index);
  if (!place) return '';
  const count = total.toLocaleString('es');
  if (
    isBibleCite(place) ||
    units?.[readingAnchorIndex(units, index)]?.biblia ||
    !/^\d/.test(place)
  ) {
    return `${place} de ${count}`;
  }
  return `Nº ${place} de ${count}`;
}

export function formatReaderRange(
  units: Array<TocUnit | null | undefined> | null | undefined,
  start: number,
  end: number,
): string {
  if (!units?.length || end <= start) return '';
  let first = -1;
  let last = -1;
  for (let i = start; i < end; i++) {
    if (!unitHasReadableBody(units[i])) continue;
    if (first < 0) first = i;
    last = i;
  }
  if (first < 0) return '';
  let numberedFirst = -1;
  let numberedLast = -1;
  for (let i = start; i < end; i++) {
    if (!ownPlaceLabel(units[i], i)) continue;
    if (numberedFirst < 0) numberedFirst = i;
    numberedLast = i;
  }
  const a = readerPlaceLabel(units, numberedFirst >= 0 ? numberedFirst : first);
  const b = readerPlaceLabel(units, numberedLast >= 0 ? numberedLast : last);
  if (!a) return '';
  const pa = bibleCiteParts(a);
  const pb = bibleCiteParts(b);
  if (pa && pb && pa.book === pb.book && pa.chapter === pb.chapter) {
    return pa.verse === pb.verse
      ? `${pa.book} ${pa.chapter}, ${pa.verse}`
      : `${pa.book} ${pa.chapter}, ${pa.verse}–${pb.verse}`;
  }
  if (pa && pb) return a === b ? a : `${a}–${b}`;
  if (a === b) return /^\d/.test(a) ? `Nº ${a}` : a;
  if (/^\d/.test(a)) return `Nº ${a}–${b}`;
  return `${a}–${b}`;
}
