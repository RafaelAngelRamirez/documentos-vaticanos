/**
 * Apply the committed coverage overlay to the dual-written santoral pack
 * and to the Vatican News monthly partials.
 *
 *   npx ts-node --transpile-only apply_santoral_coverage.ts
 */
import fs from 'fs';
import path from 'path';
import type { SaintRecord, SantoralManifest } from './models/santoral.model';
import { applyCoverageOverlay, readCoverageOverlay } from './src/santoral/apply_coverage_overlay';
import { readSantoralPack, writeSantoralPack } from './src/santoral/write_santoral';

const REPO = path.resolve(__dirname, '..');
const PARTIALS = path.join(__dirname, 'partials', 'santoral-news');

function monthOf(saint: SaintRecord): number | null {
  const day = (saint.feastDays || [])[0];
  if (!day || !/^\d{2}-\d{2}$/.test(day)) return null;
  return Number(day.slice(0, 2));
}

function patchPartials(overlaySaints: SaintRecord[]): void {
  const byMonth = new Map<number, SaintRecord[]>();
  for (const s of overlaySaints) {
    const m = monthOf(s);
    if (!m) continue;
    if (!byMonth.has(m)) byMonth.set(m, []);
    byMonth.get(m)!.push(s);
  }
  for (const [month, saints] of byMonth) {
    const file = path.join(
      PARTIALS,
      `month-${String(month).padStart(2, '0')}.json`,
    );
    if (!fs.existsSync(file)) continue;
    const partial = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      month: number;
      generatedAt?: string;
      saintCount: number;
      saints: SaintRecord[];
    };
    const ids = new Set(partial.saints.map((s) => s.id));
    for (const s of saints) {
      if (!ids.has(s.id)) {
        partial.saints.push(s);
        ids.add(s.id);
      }
    }
    partial.saintCount = partial.saints.length;
    fs.writeFileSync(file, JSON.stringify(partial, null, 2) + '\n', 'utf8');
    console.log(`Partial month ${month}: ${partial.saintCount} saints`);
  }
}

function main(): void {
  const pack = readSantoralPack();
  if (!pack) {
    throw new Error('canonical santoral pack missing');
  }
  const overlay = readCoverageOverlay();
  const saints = applyCoverageOverlay(pack.saints, overlay);
  const next: SantoralManifest = {
    ...pack,
    generatedAt: new Date().toISOString(),
    sourceNote:
      'Santoral offline: Padres/autores del corpus + biografías de vatican.va/news_services/liturgy/saints (ES) + Santo del día de Vatican News (vaticannews.va/es/santos) y vaticanstate.va (notas/RSS). Los días que Vatican News deja vacíos se cubren con el elogio del Martyrologium Romanum 2004. Las feastDays de fichas de causesanti.va salen de la Memoria Liturgica del Dicasterio. El overlay scripts-descarga/santoral_coverage_overlay.json conserva esas fichas. No inventa vidas; no incluye el Martirologio Romano completo (libro impreso).',
    saints,
  };
  const result = writeSantoralPack(next);
  patchPartials(overlay.addSaints || []);
  console.log(
    `Coverage applied: ${pack.saints.length} → ${result.saintCount} saints`,
  );
}

main();
