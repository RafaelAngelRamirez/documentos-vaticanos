import { Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { CorpusService } from '../corpus/corpus.service';
import { ByokKeyStore } from './byok-key.store';
import {
  buildByokPrompt,
  byokChatBody,
  finalizeByokSynthesis,
  passageId,
  redactSecret,
  selectPassagesForProvider,
  xaiChatCompletionsUrl,
  type ByokPassage,
  type ByokSynthesis,
} from './byok-synthesis.logic';

export interface ByokRunResult {
  synthesis: ByokSynthesis | null;
  warning: string | null;
  error: string | null;
  sent: ByokPassage[];
}

@Injectable({ providedIn: 'root' })
export class ByokSynthesisService {
  constructor(
    private readonly keys: ByokKeyStore,
    private readonly corpus: CorpusService,
  ) {}

  async run(
    query: string,
    refs: readonly { documentId: string; unitIndex: number }[],
    opts: { includeBible?: boolean } = {},
  ): Promise<ByokRunResult> {
    const key = await this.keys.get();
    if (!key) {
      return {
        synthesis: null,
        warning: null,
        error: 'Guarda una clave BYOK en Ajustes para pedir la síntesis.',
        sent: [],
      };
    }
    const opened = await firstValueFrom(
      this.corpus.ensureUnitTexts(
        refs.map((row) => ({
          documentId: row.documentId,
          unitIndex: row.unitIndex,
        })),
      ),
    );
    const passages: ByokPassage[] = (opened || []).map((unit) => ({
      id: passageId(unit.documentId, unit.unitIndex),
      documentId: unit.documentId,
      unitIndex: unit.unitIndex,
      text: String(unit.article?.contenido || ''),
    }));
    const selected = selectPassagesForProvider(passages, opts);
    if (!selected.send.length) {
      return {
        synthesis: {
          abstain: true,
          claims: [],
          dropped: 0,
          label: 'Síntesis IA',
        },
        warning: selected.warning,
        error: null,
        sent: [],
      };
    }
    const prompt = buildByokPrompt(query, selected.send);
    try {
      const response = await fetch(xaiChatCompletionsUrl(), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(byokChatBody(prompt)),
      });
      if (!response.ok) {
        return {
          synthesis: null,
          warning: selected.warning,
          error: `El proveedor respondió ${response.status}.`,
          sent: selected.send,
        };
      }
      const payload = (await response.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const raw = String(payload?.choices?.[0]?.message?.content || '');
      return {
        synthesis: finalizeByokSynthesis(raw, selected.send),
        warning: selected.warning,
        error: null,
        sent: selected.send,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'No se pudo sintetizar.';
      return {
        synthesis: null,
        warning: selected.warning,
        error: redactSecret(message, key),
        sent: selected.send,
      };
    }
  }
}
