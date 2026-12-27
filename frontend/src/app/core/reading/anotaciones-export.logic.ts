/**
 * Exportación local de subrayados, marcadores y notas.
 * El archivo no lleva el cuerpo del corpus: solo el extracto propio.
 */

export interface ExportableAnotacion {
  kind: 'subrayado' | 'nota' | 'marcador' | string;
  documentId: string;
  unitIndex: number;
  unitLabel?: string | null;
  excerpt?: string;
  nota?: string;
}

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

export function downloadLocalText(filename: string, body: string): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([body], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
