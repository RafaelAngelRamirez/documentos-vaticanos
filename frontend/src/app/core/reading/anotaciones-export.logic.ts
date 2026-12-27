/**
 * Exportación local de subrayados, marcadores y notas.
 * El archivo no lleva el cuerpo del corpus: solo el extracto propio.
 * En el WebView nativo el enlace blob no guarda; se comparte o se copia.
 */

export interface ExportableAnotacion {
  kind: 'subrayado' | 'nota' | 'marcador' | string;
  documentId: string;
  unitIndex: number;
  unitLabel?: string | null;
  excerpt?: string;
  nota?: string;
}

export type LocalTextSaveResult =
  | { ok: true; method: 'download' | 'share' | 'clipboard' }
  | { ok: false; reason: 'empty' | 'cancelled' | 'failed' };

export function formatAnotacionesExport(
  items: ExportableAnotacion[] | null | undefined,
): string {
  const lines: string[] = [];
  for (const a of items ?? []) {
    if (a.kind === 'marcador') {
      lines.push(`★ ${a.unitLabel || a.documentId} · Nº ${a.unitIndex}`);
      continue;
    }
    lines.push(
      `«${a.excerpt ?? ''}»${a.nota ? `\n  ${a.nota}` : ''}\n  — ${
        a.unitLabel || a.documentId
      } · Nº ${a.unitIndex}`,
    );
  }
  return lines.length ? `${lines.join('\n\n')}\n` : '';
}

export function exportOutcomeKey(result: LocalTextSaveResult): string {
  if (!result.ok) {
    if (result.reason === 'empty') return 'reader.export_empty';
    if (result.reason === 'cancelled') return 'reader.export_cancelled';
    return 'reader.export_failed';
  }
  if (result.method === 'share') return 'reader.export_shared';
  if (result.method === 'clipboard') return 'reader.export_copied';
  return 'reader.export_done';
}

function downloadBlob(filename: string, body: string): boolean {
  if (typeof document === 'undefined') return false;
  const blob = new Blob([body], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return true;
}

async function shareFile(filename: string, body: string): Promise<
  'shared' | 'cancelled' | 'unavailable'
> {
  if (typeof navigator === 'undefined' || typeof File === 'undefined') {
    return 'unavailable';
  }
  const file = new File([body], filename, { type: 'text/plain' });
  const payload = { files: [file], title: filename };
  if (typeof navigator.canShare === 'function' && !navigator.canShare(payload)) {
    return 'unavailable';
  }
  if (typeof navigator.share !== 'function') return 'unavailable';
  try {
    await navigator.share(payload);
    return 'shared';
  } catch (err) {
    const name = err && typeof err === 'object' && 'name' in err ? String(err.name) : '';
    if (name === 'AbortError') return 'cancelled';
    return 'unavailable';
  }
}

async function copyText(body: string): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
    return false;
  }
  try {
    await navigator.clipboard.writeText(body);
    return true;
  } catch {
    return false;
  }
}

/**
 * Saca el texto del aparato. `native` es el WebView de Capacitor:
 * ahí no se usa el enlace blob, que no suele guardar nada.
 */
export async function saveLocalText(
  filename: string,
  body: string,
  opts?: { native?: boolean },
): Promise<LocalTextSaveResult> {
  if (!String(body ?? '').trim()) return { ok: false, reason: 'empty' };
  if (opts?.native) {
    const shared = await shareFile(filename, body);
    if (shared === 'shared') return { ok: true, method: 'share' };
    if (shared === 'cancelled') return { ok: false, reason: 'cancelled' };
    if (await copyText(body)) return { ok: true, method: 'clipboard' };
    return { ok: false, reason: 'failed' };
  }
  if (downloadBlob(filename, body)) return { ok: true, method: 'download' };
  if (await copyText(body)) return { ok: true, method: 'clipboard' };
  return { ok: false, reason: 'failed' };
}

/** @deprecated Usar saveLocalText. Se conserva para llamadas síncronas de prueba. */
export function downloadLocalText(filename: string, body: string): void {
  downloadBlob(filename, body);
}
