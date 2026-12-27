/**
 * Capa 2: síntesis BYOK opcional.
 * La recuperación sigue offline. Al proveedor solo van pasajes con id.
 * El verificador local exige citas literales o abstención.
 */

export const BIBLE_PUEBLO_DE_DIOS_ID = 'bible-pueblo-de-dios-es';

export const BYOK_COPYRIGHT_POLICY = {
  bibleDocumentId: BIBLE_PUEBLO_DE_DIOS_ID,
  defaultExcludeBible: true,
  warning:
    'La Biblia Pueblo de Dios tiene copyright. Por defecto no se envía al proveedor. Si la incluyes, el texto sale de este dispositivo hacia tu proveedor BYOK.',
} as const;

export interface ByokPassage {
  id: string;
  documentId: string;
  unitIndex: number;
  text: string;
}

export interface ByokClaim {
  text: string;
  quote: string;
  passageId: string;
}

export interface ByokSynthesis {
  abstain: boolean;
  claims: ByokClaim[];
  dropped: number;
  label: 'Síntesis IA';
}

export function passageId(documentId: string, unitIndex: number): string {
  return `${documentId}#${unitIndex}`;
}

export function isCopyrightedBible(documentId: string): boolean {
  return documentId === BIBLE_PUEBLO_DE_DIOS_ID;
}

export function selectPassagesForProvider(
  passages: readonly ByokPassage[],
  opts: { includeBible?: boolean } = {},
): {
  send: ByokPassage[];
  excludedBible: ByokPassage[];
  warning: string | null;
} {
  const includeBible = opts.includeBible === true;
  const send: ByokPassage[] = [];
  const excludedBible: ByokPassage[] = [];
  for (const passage of passages) {
    if (isCopyrightedBible(passage.documentId) && !includeBible) {
      excludedBible.push(passage);
      continue;
    }
    send.push(passage);
  }
  return {
    send,
    excludedBible,
    warning: excludedBible.length ? BYOK_COPYRIGHT_POLICY.warning : null,
  };
}

export function buildByokPrompt(
  query: string,
  passages: readonly ByokPassage[],
): { system: string; user: string } {
  const blocks = passages
    .map((p) => `[${p.id}]\n${p.text}`)
    .join('\n\n');
  return {
    system: [
      'Eres un asistente de estudio del corpus local.',
      'Responde solo con JSON.',
      'Forma: {"abstain":boolean,"claims":[{"text":"...","quote":"...","passageId":"docId#unidad"}]}',
      'Cada quote debe ser una subcadena literal de un pasaje enviado.',
      'Si no puedes citar, abstain=true y claims=[].',
      'Sin web. Sin fuentes externas. Temperatura 0.',
    ].join(' '),
    user: [`Consulta: ${query}`, 'Pasajes:', blocks || '(ninguno)'].join('\n'),
  };
}

export function parseByokResponse(raw: string): {
  abstain: boolean;
  claims: ByokClaim[];
} {
  const text = String(raw || '').trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return { abstain: true, claims: [] };
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as {
      abstain?: unknown;
      claims?: unknown;
    };
    const claims: ByokClaim[] = [];
    if (Array.isArray(parsed.claims)) {
      for (const row of parsed.claims) {
        if (!row || typeof row !== 'object') continue;
        const item = row as Record<string, unknown>;
        const claimText = String(item['text'] || '').trim();
        const quote = String(item['quote'] || '');
        const id = String(item['passageId'] || '').trim();
        if (!claimText || !quote || !id) continue;
        claims.push({ text: claimText, quote, passageId: id });
      }
    }
    return { abstain: parsed.abstain === true, claims };
  } catch {
    return { abstain: true, claims: [] };
  }
}

export function verifyByokClaims(
  claims: readonly ByokClaim[],
  passages: readonly ByokPassage[],
): { kept: ByokClaim[]; dropped: number } {
  const byId = new Map(passages.map((p) => [p.id, p.text]));
  const kept: ByokClaim[] = [];
  let dropped = 0;
  for (const claim of claims) {
    const source = byId.get(claim.passageId);
    if (!source || !claim.quote || !source.includes(claim.quote)) {
      dropped += 1;
      continue;
    }
    kept.push(claim);
  }
  return { kept, dropped };
}

export function finalizeByokSynthesis(
  raw: string,
  passages: readonly ByokPassage[],
): ByokSynthesis {
  const parsed = parseByokResponse(raw);
  if (parsed.abstain) {
    return { abstain: true, claims: [], dropped: parsed.claims.length, label: 'Síntesis IA' };
  }
  const verified = verifyByokClaims(parsed.claims, passages);
  if (!verified.kept.length) {
    return {
      abstain: true,
      claims: [],
      dropped: verified.dropped,
      label: 'Síntesis IA',
    };
  }
  return {
    abstain: false,
    claims: verified.kept,
    dropped: verified.dropped,
    label: 'Síntesis IA',
  };
}

export function xaiChatCompletionsUrl(
  base = 'https://api.x.ai/v1',
): string {
  return `${String(base).replace(/\/$/, '')}/chat/completions`;
}

export function byokChatBody(
  prompt: { system: string; user: string },
  model = 'grok-2-latest',
): Record<string, unknown> {
  return {
    model,
    temperature: 0,
    messages: [
      { role: 'system', content: prompt.system },
      { role: 'user', content: prompt.user },
    ],
  };
}

export function redactSecret(value: string, secret: string | null): string {
  const text = String(value || '');
  if (!secret) return text;
  return text.split(secret).join('[clave]');
}
