/**
 * Salto a un numeral o a una cita de unidad. No altera el texto del corpus:
 * solo localiza el unitIndex cuya etiqueta ya muestra el lector.
 */

import {
  unitDisplayLabel,
  type TocUnit,
} from '../../services/document-toc.logic';

export function normalizeJumpQuery(raw: string | null | undefined): string {
  return String(raw ?? '')
    .trim()
    .replace(/^n[ºo°.]?\s*/i, '')
    .replace(/\s+/g, ' ');
}

function foldJump(value: string): string {
  return normalizeJumpQuery(value)
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '');
}

function verseNumberOf(unit: TocUnit): string {
  const bib = unit.biblia as
    | { versiculo?: number; consecutivo_versiculo?: string }
    | undefined;
  if (typeof bib?.versiculo === 'number' && bib.versiculo > 0) {
    return String(bib.versiculo);
  }
  const packed = String(bib?.consecutivo_versiculo ?? '').trim();
  const m = packed.match(/(\d+)\s*$/);
  return m ? m[1] : '';
}

/**
 * Primer unitIndex cuya etiqueta, consecutivo o versículo coincide.
 * `null` si la consulta está vacía o no hay coincidencia.
 */
export function findUnitIndexForJump(
  units: Array<TocUnit | null | undefined> | null | undefined,
  query: string | null | undefined,
): number | null {
  const needle = foldJump(query ?? '');
  if (!needle || !units?.length) return null;

  const digits = /^\d+$/.test(needle);

  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    if (!unit) continue;
    const label = foldJump(unitDisplayLabel(unit, i));
    if (label === needle) return i;
    const consecutivo = foldJump(String(unit.consecutivo ?? ''));
    if (consecutivo && consecutivo === needle) return i;
    if (digits) {
      const verse = verseNumberOf(unit);
      if (verse && verse === needle && label.endsWith(needle)) return i;
    }
  }

  if (!digits) {
    for (let i = 0; i < units.length; i++) {
      const unit = units[i];
      if (!unit) continue;
      const label = foldJump(unitDisplayLabel(unit, i));
      if (label.includes(needle)) return i;
    }
  }

  return null;
}
