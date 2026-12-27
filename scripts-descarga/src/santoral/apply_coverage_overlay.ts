/**
 * Merge the committed santoral coverage overlay into a saint list.
 * Adds missing day fichas and fills verified feastDays without dropping bios.
 */
import fs from 'fs';
import path from 'path';
import type { SaintRecord } from '../../models/santoral.model';
import { mergeSaints } from './write_santoral';

export interface CoverageOverlay {
  addSaints?: SaintRecord[];
  feastDaysById?: Record<string, string[]>;
}

export const COVERAGE_OVERLAY_PATH = path.join(
  __dirname,
  '..',
  '..',
  'santoral_coverage_overlay.json',
);

export function readCoverageOverlay(
  file = COVERAGE_OVERLAY_PATH,
): CoverageOverlay {
  if (!fs.existsSync(file)) return {};
  return JSON.parse(fs.readFileSync(file, 'utf8')) as CoverageOverlay;
}

export function applyCoverageOverlay(
  saints: SaintRecord[],
  overlay: CoverageOverlay = readCoverageOverlay(),
): SaintRecord[] {
  let next = mergeSaints(saints, overlay.addSaints || []);
  const patches = overlay.feastDaysById || {};
  next = next.map((s) => {
    const extra = patches[s.id];
    if (!extra || !extra.length) return s;
    const feast = Array.from(new Set([...(s.feastDays || []), ...extra])).sort();
    return { ...s, feastDays: feast };
  });
  return next;
}
