/**
 * Pure corpus load + durable-store seam (no Angular, no relative TS imports).
 * Node tests load this file via --experimental-strip-types. An import of
 * cite.ts does not resolve there (extensionless specifier, moduleResolution
 * node). Pack matching stays `meta.id === id`, the same rule as matchesPackId.
 *
 * Production wiring: CorpusService → CorpusLoadEngine + IndexedDbCorpusStore.
 */

// --- Minimal corpus shapes ---
// Subset of corpus.models.ts. Strip-types tests load this file alone, so
// do not import corpus.models.ts from here.

export interface DocumentMeta {
  id: string;
  title: string;
  shortTitle?: string;
  kind: string;
  locale?: string;
  sourceUrl?: string;
  author?: string;
  compiler?: string;
  sourceNote?: string;
  translationProvenance?: 'official' | 'ai';
  bodyPath: string;
  indexPath: string;
  unitCount?: number;
  /**
   * Short hex digest of content.json (first 12 of sha256). When present,
   * OCR/text repairs invalidate IndexedDB even if unitCount is unchanged.
   */
  contentHash?: string;
  /**
   * `patristica` when this work lives in the offline pack, not in the base APK.
   * Absent on documents that ship inside the app.
   */
  packId?: string;
  /** Full SHA-256 of canonical content.json. Set by the patristic pack. */
  contentSha256?: string;
  /** Byte length of that content.json. */
  contentBytes?: number;
}

export interface CorpusManifest {
  version: number | string;
  generatedAt?: string;
  documents: DocumentMeta[];
}

export interface Article {
  index_array?: number;
  consecutivo: string;
  contenido: string;
  referencias?: unknown[];
  biblia?: unknown;
}

export interface Indice {
  indice: { [key: string]: number[] };
  indice_por_punto: { [key: number]: number | null };
}

export interface LoadedDocument {
  meta: DocumentMeta;
  documento: Article[];
  indice: Indice;
  /**
   * True when `documento` may have holes (windowed / chunked load).
   * Reader may render; search / full-body callers should `ensureLoaded`.
   */
  partial?: boolean;
}

/**
 * Index-only load for progressive search (PR2b).
 * `bodyLoaded` is false until {@link CorpusLoadEngine.ensureLoaded} hydrates body.
 */
export interface IndexedDocument {
  meta: DocumentMeta;
  indice: Indice;
  bodyLoaded: boolean;
  /** Empty array when body not loaded; full units after ensureLoaded. */
  documento: Article[];
}

// --- Durable store ---

export interface StoredManifest {
  version: string | number;
  generatedAt?: string;
  documents: DocumentMeta[];
  savedAt: number;
}

export interface StoredDocument {
  documentId: string;
  fingerprint: string;
  meta: DocumentMeta;
  documento: Article[];
  indice: Indice;
  savedAt: number;
}

/**
 * Fingerprint for a document relative to the current pack entry.
 * Path / unitCount changes force re-download; new docs miss the store.
 * Pack-global version is omitted so unchanged books survive unrelated adds.
 */
export function documentFingerprint(meta: DocumentMeta): string {
  return [
    meta.id,
    meta.bodyPath || '',
    meta.indexPath || '',
    meta.unitCount == null ? '' : String(meta.unitCount),
    meta.contentHash || '',
  ].join('|');
}

export function isStoredDocumentValid(
  stored: StoredDocument | null | undefined,
  meta: DocumentMeta
): boolean {
  if (!stored || !meta) {
    return false;
  }
  if (stored.documentId !== meta.id) {
    return false;
  }
  if (!Array.isArray(stored.documento) || !stored.indice) {
    return false;
  }
  return stored.fingerprint === documentFingerprint(meta);
}

export function toStoredManifest(manifest: {
  version?: string | number;
  generatedAt?: string;
  documents: DocumentMeta[];
}): StoredManifest {
  return {
    version: manifest.version ?? '0',
    generatedAt: manifest.generatedAt,
    documents: Array.isArray(manifest.documents) ? manifest.documents : [],
    savedAt: Date.now(),
  };
}

export const BODY_CHUNK_SIZE = 40;

/** Ship file grouping (corpus-compress.js). Keep in sync with scripts/corpus-compress.js. */
export const SHIP_BODY_CHUNK_SIZE = 500;

export interface BodyChunksSpec {
  v: number;
  chunkSize: number;
  unitCount: number;
}

export function chunksSpecPathFromBody(bodyPath: string): string {
  return String(bodyPath || '').replace(/content\.json$/i, 'chunks.json');
}

export function shipChunkPathFromBody(bodyPath: string, chunk: number): string {
  return String(bodyPath || '').replace(/content\.json$/i, `c/${chunk}.json`);
}

/** Bible citation index written next to ship chunks (corpus-compress). */
export function citeMapPathFromBody(bodyPath: string): string {
  return String(bodyPath || '').replace(/content\.json$/i, 'cite-map.json');
}

/**
 * Expand a ship index (`v: 2` delta lists) into the classic
 * `{ indice, indice_por_punto }` shape. Returns null when `raw` is not
 * that pack, so classic index.json still loads. Same rules as
 * scripts/index-pack.js `unpackIndex`.
 */
export function unpackShipIndex(raw: unknown): Indice | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as { v?: unknown; t?: unknown; p?: unknown };
  if (obj.v !== 2 || typeof obj.t !== 'string') return null;

  const indice: Indice['indice'] = {};
  if (obj.t.length) {
    for (const line of obj.t.split('\n')) {
      const tab = line.indexOf('\t');
      if (tab < 0) {
        if (line.length) indice[line] = [];
        continue;
      }
      const term = line.slice(0, tab);
      const rest = line.slice(tab + 1);
      if (!rest) {
        indice[term] = [];
        continue;
      }
      const parts = rest.split(',');
      const arr = new Array<number>(parts.length);
      let prev = 0;
      for (let i = 0; i < parts.length; i++) {
        const d = Number(parts[i]);
        if (!Number.isFinite(d)) return null;
        prev += d;
        arr[i] = prev;
      }
      indice[term] = arr;
    }
  }

  const indice_por_punto: Indice['indice_por_punto'] = {};
  if (typeof obj.p === 'string') {
    if (obj.p.length) {
      if (obj.p.charAt(0) === '{') {
        try {
          const parsed = JSON.parse(obj.p) as unknown;
          if (!copyShipPoints(parsed, indice_por_punto)) return null;
        } catch {
          return null;
        }
      } else {
        const parts = obj.p.split(',');
        for (let i = 0; i < parts.length; i++) {
          if (parts[i] === '') indice_por_punto[i] = null;
          else {
            const n = Number(parts[i]);
            if (!Number.isFinite(n)) return null;
            indice_por_punto[i] = n;
          }
        }
      }
    }
  } else if (obj.p && typeof obj.p === 'object' && !Array.isArray(obj.p)) {
    if (!copyShipPoints(obj.p, indice_por_punto)) return null;
  } else if (obj.p != null) {
    return null;
  }

  return { indice, indice_por_punto };
}

function copyShipPoints(
  src: unknown,
  dest: Indice['indice_por_punto'],
): boolean {
  if (!src || typeof src !== 'object' || Array.isArray(src)) return false;
  const rec = src as { [key: string]: unknown };
  for (const k of Object.keys(rec)) {
    const v = rec[k];
    if (v == null) {
      dest[Number(k)] = null;
      continue;
    }
    const n = Number(v);
    if (!Number.isFinite(n)) return false;
    dest[Number(k)] = n;
  }
  return true;
}

export function chunkIndexForUnit(
  unitIndex: number,
  size: number = BODY_CHUNK_SIZE
): number {
  if (!Number.isFinite(unitIndex) || unitIndex < 0) return 0;
  return Math.floor(unitIndex / size);
}

export function chunkRangeForWindow(
  from: number,
  to: number,
  size: number = BODY_CHUNK_SIZE
): { fromChunk: number; toChunk: number } {
  const a = Math.max(0, Math.min(from, to));
  const b = Math.max(0, Math.max(from, to));
  return {
    fromChunk: chunkIndexForUnit(a, size),
    toChunk: chunkIndexForUnit(b, size),
  };
}

export function windowIsFilled(
  documento: Article[] | undefined,
  from: number,
  to: number
): boolean {
  if (!documento || !documento.length) return false;
  const start = Math.max(0, from);
  const end = Math.min(documento.length, Math.max(from, to));
  for (let i = start; i < end; i++) {
    if (!documento[i]) return false;
  }
  return start < end || from >= end;
}

export interface StoredDocumentHead {
  documentId: string;
  fingerprint: string;
  meta: DocumentMeta;
  unitCount: number;
  chunkCount: number;
  savedAt: number;
  hasIndex?: boolean;
}

export interface CorpusDurableStore {
  getManifest(): Promise<StoredManifest | null>;
  setManifest(manifest: StoredManifest): Promise<void>;
  getDocument(documentId: string): Promise<StoredDocument | null>;
  setDocument(doc: StoredDocument): Promise<void>;
  deleteDocument(documentId: string): Promise<void>;
  clear(): Promise<void>;
  /** Optional: read only a range of units (chunked stores). */
  getUnits?(
    documentId: string,
    from: number,
    to: number
  ): Promise<Article[] | null>;
  /** Optional: fingerprint + counts without cloning the body. */
  peekDocument?(
    documentId: string
  ): Promise<Pick<
    StoredDocument,
    'documentId' | 'fingerprint' | 'meta' | 'savedAt'
  > | null>;
}

/** In-memory durable store for tests (shared across engine restarts). */
export class MemoryCorpusStore implements CorpusDurableStore {
  private manifest: StoredManifest | null = null;
  private docs: Map<string, StoredDocument> = new Map();

  async getManifest(): Promise<StoredManifest | null> {
    return this.manifest
      ? { ...this.manifest, documents: [...this.manifest.documents] }
      : null;
  }

  async setManifest(manifest: StoredManifest): Promise<void> {
    this.manifest = {
      ...manifest,
      documents: [...manifest.documents],
    };
  }

  async getDocument(documentId: string): Promise<StoredDocument | null> {
    const d = this.docs.get(documentId);
    return d
      ? { ...d, documento: [...d.documento], meta: { ...d.meta } }
      : null;
  }

  async setDocument(doc: StoredDocument): Promise<void> {
    this.docs.set(doc.documentId, {
      ...doc,
      meta: { ...doc.meta },
      documento: [...doc.documento],
      indice: {
        indice: { ...(doc.indice?.indice || {}) },
        indice_por_punto: { ...(doc.indice?.indice_por_punto || {}) },
      },
    });
  }

  async deleteDocument(documentId: string): Promise<void> {
    this.docs.delete(documentId);
  }

  async peekDocument(
    documentId: string
  ): Promise<Pick<
    StoredDocument,
    'documentId' | 'fingerprint' | 'meta' | 'savedAt'
  > | null> {
    const d = this.docs.get(documentId);
    if (!d) return null;
    return {
      documentId: d.documentId,
      fingerprint: d.fingerprint,
      meta: { ...d.meta },
      savedAt: d.savedAt,
    };
  }

  async getUnits(
    documentId: string,
    from: number,
    to: number
  ): Promise<Article[] | null> {
    const d = this.docs.get(documentId);
    if (!d || !Array.isArray(d.documento)) return null;
    const start = Math.max(0, from);
    const end = Math.min(d.documento.length, Math.max(from, to));
    return d.documento.slice(start, end).map((a) => ({ ...a }));
  }

  async clear(): Promise<void> {
    this.manifest = null;
    this.docs.clear();
  }

  size(): number {
    return this.docs.size;
  }
}

// --- Load engine ---

export const CORPUS_ROOT = 'assets/corpus';
export const MANIFEST_URL = `${CORPUS_ROOT}/manifest.json`;

export type CorpusHttpGet = <T>(url: string) => Promise<T>;

export interface CorpusLoadEngineOptions {
  httpGet: CorpusHttpGet;
  store: CorpusDurableStore;
  onHttpGet?: (url: string) => void;
  /**
   * Parsed JSON from the installed patristic pack.
   * `undefined` means this URL is not in the pack.
   */
  readLocalJson?: (url: string) => Promise<unknown | undefined>;
  /** Installed patristic documents. Empty when the pack is not on the device. */
  installedPack?: () => Promise<DocumentMeta[]>;
}

const PATRISTIC_PACK_ID = 'patristica';

function withoutPatristicPack(docs: DocumentMeta[]): DocumentMeta[] {
  return docs.filter((d) => d.packId !== PATRISTIC_PACK_ID);
}

function mergePatristicPack(
  base: DocumentMeta[],
  installed: DocumentMeta[],
): DocumentMeta[] {
  const ids = new Set(base.map((d) => d.id));
  const extra = (installed || []).filter(
    (d) => d && d.packId === PATRISTIC_PACK_ID && d.id && !ids.has(d.id),
  );
  return extra.length ? base.concat(extra) : base;
}

/**
 * Load path: in-memory → durable store (if fingerprint valid) → HTTP.
 * Write-through on HTTP success. clearMemory() simulates page reload.
 */
export class CorpusLoadEngine {
  private manifest: DocumentMeta[] | null = null;
  private packVersion: string | number | null = null;
  private cache: Map<string, LoadedDocument> = new Map();
  /** Index-only memory cache (PR2b). Not written to durable store alone. */
  private indexCache: Map<string, Indice> = new Map();
  private manifestInflight: Promise<DocumentMeta[]> | null = null;
  private inflight: Map<string, Promise<LoadedDocument>> = new Map();
  private indexInflight: Map<string, Promise<IndexedDocument>> = new Map();

  private httpGet: CorpusHttpGet;
  private store: CorpusDurableStore;
  private onHttpGet: ((url: string) => void) | undefined;
  private readLocalJson: ((url: string) => Promise<unknown | undefined>) | undefined;
  private installedPack: (() => Promise<DocumentMeta[]>) | undefined;
  private installedDocs: DocumentMeta[] = [];
  private packDocIds: Set<string> = new Set();

  constructor(options: CorpusLoadEngineOptions) {
    this.httpGet = options.httpGet;
    this.store = options.store;
    this.onHttpGet = options.onHttpGet;
    this.readLocalJson = options.readLocalJson;
    this.installedPack = options.installedPack;
  }

  clearMemory(): void {
    this.manifest = null;
    this.packVersion = null;
    this.cache.clear();
    this.indexCache.clear();
    this.manifestInflight = null;
    this.inflight.clear();
    this.indexInflight.clear();
  }

  hasManifestInMemory(): boolean {
    return this.manifest !== null;
  }

  listDocuments(): DocumentMeta[] {
    return this.manifest ? [...this.manifest] : [];
  }

  getMeta(documentId: string): DocumentMeta | undefined {
    return this.manifest?.find((d) => this.matchesMeta(d, documentId));
  }

  getLoaded(documentId: string): LoadedDocument | undefined {
    return this.cache.get(documentId);
  }

  /** Cached inverted index without requiring a full body load. */
  getIndex(documentId: string): Indice | undefined {
    const full = this.cache.get(documentId);
    if (full) return full.indice;
    return this.indexCache.get(documentId);
  }

  /**
   * Load inverted index only (index.json). Does not fetch content.json.
   * Reuses full cache / durable full doc when available.
   * Never writes a body-less document to durable storage.
   */
  async ensureIndex(documentId: string): Promise<IndexedDocument> {
    const full = this.cache.get(documentId);
    if (full) {
      return {
        meta: full.meta,
        indice: full.indice,
        bodyLoaded: true,
        documento: full.documento,
      };
    }

    const pending = this.indexInflight.get(documentId);
    if (pending) return pending;

    const request = this.loadIndexOnly(documentId).finally(() => {
      this.indexInflight.delete(documentId);
    });
    this.indexInflight.set(documentId, request);
    return request;
  }

  private async loadIndexOnly(documentId: string): Promise<IndexedDocument> {
    const metas = await this.loadManifest();
    const meta = metas.find((m) => this.matchesMeta(m, documentId));
    if (!meta) {
      throw new Error(`Document not found in manifest: ${documentId}`);
    }

    // Race: full load may have completed while we waited on manifest.
    const full = this.cache.get(meta.id);
    if (full) {
      return {
        meta: full.meta,
        indice: full.indice,
        bodyLoaded: true,
        documento: full.documento,
      };
    }

    // Durable full doc → use index without HTTP body.
    try {
      const stored = await this.store.getDocument(meta.id);
      if (isStoredDocumentValid(stored, meta) && stored) {
        const indice = this.normalizeIndex(stored.indice);
        this.indexCache.set(meta.id, indice);
        // Promote to full memory cache so subsequent ensureLoaded is free.
        const loaded: LoadedDocument = {
          meta,
          documento: this.stampIndexArray(
            Array.isArray(stored.documento)
              ? ([...stored.documento] as Article[])
              : [],
          ),
          indice,
        };
        this.remember(loaded);
        return {
          meta,
          indice,
          bodyLoaded: true,
          documento: loaded.documento,
        };
      }
    } catch {
      /* fall through */
    }

    const cachedIdx = this.indexCache.get(meta.id);
    if (cachedIdx) {
      return {
        meta,
        indice: cachedIdx,
        bodyLoaded: false,
        documento: [],
      };
    }

    const indexUrl = this.resolveAssetPath(meta.indexPath);
    const rawIndex = await this.getJson<unknown>(indexUrl);
    const indice = this.normalizeIndex(rawIndex);
    this.indexCache.set(meta.id, indice);
    return {
      meta,
      indice,
      bodyLoaded: false,
      documento: [],
    };
  }

  async loadManifest(): Promise<DocumentMeta[]> {
    if (this.manifest) {
      return this.manifest;
    }
    if (this.manifestInflight) {
      return this.manifestInflight;
    }

    this.manifestInflight = this.fetchManifest().finally(() => {
      this.manifestInflight = null;
    });
    return this.manifestInflight;
  }

  /**
   * Replace the in-memory patristic set after a local install.
   * Documents already in the base manifest stay there and are not fetched.
   */
  setInstalledPack(docs: DocumentMeta[]): void {
    this.installedDocs = (docs || []).filter(
      (d) => d && d.packId === PATRISTIC_PACK_ID && !!d.id,
    );
    if (this.manifest) {
      const base = withoutPatristicPack(this.manifest);
      this.manifest = mergePatristicPack(base, this.installedDocs);
    }
    this.rebuildPackIds();
  }

  private rebuildPackIds(): void {
    const baseIds = new Set(
      withoutPatristicPack(this.manifest || []).map((d) => d.id),
    );
    this.packDocIds = new Set(
      this.installedDocs.filter((d) => d.id && !baseIds.has(d.id)).map((d) => d.id),
    );
  }

  private isPackOwned(url: string): boolean {
    const match = String(url || '').match(/(?:^|\/)documents\/([^/]+)\//);
    if (!match) return false;
    return this.packDocIds.has(match[1]);
  }

  private async fetchManifest(): Promise<DocumentMeta[]> {
    let documents: DocumentMeta[] | null = null;
    let version: string | number = '0';
    let generatedAt: string | undefined;
    let fromNetwork = false;
    let networkErr: unknown = null;
    try {
      const raw = await this.getJson<CorpusManifest>(MANIFEST_URL);
      documents = raw?.documents ?? [];
      version = raw?.version ?? '0';
      generatedAt = raw?.generatedAt;
      fromNetwork = true;
    } catch (err) {
      networkErr = err;
    }
    if (!fromNetwork) {
      try {
        const stored = await this.store.getManifest();
        if (stored?.documents?.length) {
          documents = stored.documents;
          version = stored.version;
          generatedAt = stored.generatedAt;
        }
      } catch {
        /* ignore */
      }
      if (!documents) throw networkErr;
    }
    const installed = this.installedPack
      ? await this.installedPack()
      : this.installedDocs;
    this.installedDocs = (installed || []).filter(
      (d) => d && d.packId === PATRISTIC_PACK_ID && !!d.id,
    );
    const base = withoutPatristicPack(documents || []);
    this.manifest = mergePatristicPack(base, this.installedDocs);
    this.packVersion = version ?? '0';
    this.rebuildPackIds();
    if (fromNetwork) {
      try {
        await this.store.setManifest(
          toStoredManifest({
            version: this.packVersion,
            generatedAt,
            documents: this.manifest,
          }),
        );
      } catch {
        /* quota / private mode */
      }
    }
    return this.manifest;
  }

  async ensureLoaded(documentId: string): Promise<LoadedDocument> {
    const cached = this.cache.get(documentId);
    if (cached && !cached.partial) {
      return cached;
    }

    const pending = this.inflight.get(documentId);
    if (pending) {
      return pending;
    }

    const request = this.loadDocument(documentId).finally(() => {
      this.inflight.delete(documentId);
    });
    this.inflight.set(documentId, request);
    return request;
  }

  private async loadDocument(documentId: string): Promise<LoadedDocument> {
    const metas = await this.loadManifest();
    const meta = metas.find((m) => this.matchesMeta(m, documentId));
    if (!meta) {
      throw new Error(`Document not found in manifest: ${documentId}`);
    }

    const byId = this.cache.get(meta.id);
    if (byId && !byId.partial && this.hasSearchIndex(byId.indice)) {
      return byId;
    }
    if (
      byId &&
      !byId.partial &&
      byId.documento &&
      byId.documento.length
    ) {
      let indice = this.indexCache.get(meta.id);
      if (!indice || !this.hasSearchIndex(indice)) {
        const indexUrl = this.resolveAssetPath(meta.indexPath);
        const rawIndex = await this.getJson<unknown>(indexUrl);
        indice = this.normalizeIndex(rawIndex);
      }
      const loaded: LoadedDocument = {
        meta,
        documento: byId.documento,
        indice,
        partial: false,
      };
      this.remember(loaded);
      this.indexCache.set(meta.id, indice);
      await this.persistLoaded(loaded);
      return loaded;
    }

    try {
      const stored = await this.store.getDocument(meta.id);
      if (isStoredDocumentValid(stored, meta) && stored) {
        const documento = this.stampIndexArray(
          Array.isArray(stored.documento)
            ? ([...stored.documento] as Article[])
            : []
        );
        if (
          !documento.length ||
          !windowIsFilled(documento, 0, documento.length)
        ) {
          throw new Error('stored body incomplete');
        }
        let indice = this.normalizeIndex(stored.indice);
        if (!this.hasSearchIndex(indice)) {
          const indexUrl = this.resolveAssetPath(meta.indexPath);
          const rawIndex = await this.getJson<unknown>(indexUrl);
          indice = this.normalizeIndex(rawIndex);
          const filled: LoadedDocument = {
            meta,
            documento,
            indice,
            partial: false,
          };
          this.remember(filled);
          this.indexCache.set(meta.id, indice);
          await this.persistLoaded(filled);
          return filled;
        }
        const loaded: LoadedDocument = {
          meta,
          documento,
          indice,
        };
        this.remember(loaded);
        return loaded;
      }
    } catch {
      /* fall through to HTTP */
    }

    const packed = await this.loadPackedBody(meta);
    let indice = this.indexCache.get(meta.id);
    if (!indice) {
      const indexUrl = this.resolveAssetPath(meta.indexPath);
      const rawIndex = await this.getJson<unknown>(indexUrl);
      indice = this.normalizeIndex(rawIndex);
    }

    const loaded: LoadedDocument = {
      meta,
      documento: packed.documento,
      indice,
      partial: packed.partial,
    };
    this.remember(loaded);
    this.indexCache.set(meta.id, indice);
    await this.persistLoaded(loaded);
    return loaded;
  }

  /**
   * Reader path: body only (no index.json), optional unit window from durable
   * chunks. Persists in the background so first paint is not blocked by IDB.
   */
  async ensureWindow(
    documentId: string,
    focusIndex: number,
    radius: number
  ): Promise<LoadedDocument> {
    const cached = this.cache.get(documentId);
    const from = Math.max(0, (focusIndex || 0) - Math.max(0, radius));
    const to = (focusIndex || 0) + Math.max(0, radius) + 1;
    if (cached && !cached.partial && cached.documento.length) {
      return cached;
    }
    if (cached && windowIsFilled(cached.documento, from, to)) {
      return cached;
    }

    // Do not join ensureLoaded inflight: that path waits on index.json + IDB.
    return this.loadWindow(documentId, from, to);
  }

  /**
   * Fill more units of a partial in-memory document (scroll / narrator).
   */
  async ensureUnits(
    documentId: string,
    from: number,
    to: number
  ): Promise<LoadedDocument> {
    const cached = this.cache.get(documentId);
    if (cached && !cached.partial) {
      return cached;
    }
    if (cached && windowIsFilled(cached.documento, from, to)) {
      return cached;
    }
    const pendingFull = this.inflight.get(documentId);
    if (pendingFull) {
      return pendingFull;
    }
    return this.loadWindow(documentId, from, to);
  }

  private async loadWindow(
    documentId: string,
    from: number,
    to: number
  ): Promise<LoadedDocument> {
    const metas = await this.loadManifest();
    const meta = metas.find((m) => this.matchesMeta(m, documentId));
    if (!meta) {
      throw new Error(`Document not found in manifest: ${documentId}`);
    }

    const byId = this.cache.get(meta.id);
    if (byId && !byId.partial) {
      return byId;
    }
    if (byId && windowIsFilled(byId.documento, from, to)) {
      return byId;
    }

    try {
      if (typeof this.store.getUnits === 'function') {
        const peek =
          typeof this.store.peekDocument === 'function'
            ? await this.store.peekDocument(meta.id)
            : await this.store.getDocument(meta.id);
        if (
          peek &&
          peek.documentId === meta.id &&
          peek.fingerprint === documentFingerprint(meta)
        ) {
          const units = await this.store.getUnits(meta.id, from, to);
          if (units && units.length) {
            const unitCount = meta.unitCount || byId?.documento.length || 0;
            const stub: StoredDocument = {
              documentId: meta.id,
              fingerprint: peek.fingerprint,
              meta,
              documento: new Array(unitCount || to),
              indice: { indice: {}, indice_por_punto: {} },
              savedAt: peek.savedAt,
            };
            const merged = this.mergeUnits(byId, meta, stub, units, from, to);
            this.remember(merged);
            return merged;
          }
        }
      }

      const storedFull = await this.store.getDocument(meta.id);
      if (isStoredDocumentValid(storedFull, meta) && storedFull) {
        const loaded: LoadedDocument = {
          meta,
          documento: this.stampIndexArray(
            Array.isArray(storedFull.documento)
              ? ([...storedFull.documento] as Article[])
              : []
          ),
          indice: this.normalizeIndex(storedFull.indice),
          partial: false,
        };
        this.remember(loaded);
        return loaded;
      }
    } catch {
      /* fall through to HTTP body */
    }

    const packed = await this.loadPackedBody(meta, from, to);
    const indice = this.indexCache.get(meta.id) || {
      indice: {},
      indice_por_punto: {},
    };
    // A later cite window (Gn 15 then Gn 21) must keep the units already
    // hydrated. loadPackedBody returns a fresh sparse array for that window.
    const documento = this.mergePackedWindow(
      this.cache.get(meta.id),
      packed.documento,
    );
    const filled = windowIsFilled(documento, 0, documento.length);
    const loaded: LoadedDocument = {
      meta,
      documento,
      indice,
      partial: packed.partial && !filled,
    };
    this.remember(loaded);
    void this.persistLoaded(loaded);
    return loaded;
  }

  /** Keep units already in the partial cache when a later window arrives. */
  private mergePackedWindow(
    existing: LoadedDocument | undefined,
    incoming: Article[],
  ): Article[] {
    if (!existing?.documento?.length) return incoming;
    const documento = existing.documento;
    if (documento.length < incoming.length) {
      documento.length = incoming.length;
    }
    for (let i = 0; i < incoming.length; i++) {
      if (incoming[i]) documento[i] = incoming[i];
    }
    return documento;
  }

  private mergeUnits(
    existing: LoadedDocument | undefined,
    meta: DocumentMeta,
    stored: StoredDocument,
    units: Article[],
    from: number,
    to: number
  ): LoadedDocument {
    const unitCount =
      stored.documento?.length ||
      meta.unitCount ||
      Math.max(to, from + units.length);
    const documento = existing?.documento?.length
      ? existing.documento
      : new Array(unitCount);
    if (documento.length < unitCount) {
      documento.length = unitCount;
    }
    for (const article of units) {
      const i =
        typeof article.index_array === 'number'
          ? article.index_array
          : documento.indexOf(article);
      if (i >= 0) {
        documento[i] = article;
        article.index_array = i;
      }
    }
    // Stamp any unstamped slice we just copied.
    for (let i = Math.max(0, from); i < Math.min(documento.length, to); i++) {
      if (documento[i]) documento[i].index_array = i;
    }
    const filled = windowIsFilled(documento, 0, documento.length);
    return {
      meta,
      documento,
      indice: existing?.indice || this.normalizeIndex(stored.indice),
      partial: !filled,
    };
  }

  private async persistLoaded(loaded: LoadedDocument): Promise<void> {
    if (loaded.partial) return;
    const storedDoc: StoredDocument = {
      documentId: loaded.meta.id,
      fingerprint: documentFingerprint(loaded.meta),
      meta: loaded.meta,
      documento: loaded.documento,
      indice: loaded.indice,
      savedAt: Date.now(),
    };
    try {
      await this.store.setDocument(storedDoc);
    } catch {
      /* quota — keep memory only */
    }
  }

  private hasSearchIndex(indice: Indice | undefined): boolean {
    if (!indice) return false;
    return Object.keys(indice.indice || {}).length > 0;
  }

  async ensureAllLoaded(): Promise<LoadedDocument[]> {
    const metas = await this.loadManifest();
    if (!metas.length) {
      return [];
    }
    return Promise.all(metas.map((m) => this.ensureLoaded(m.id)));
  }

  normalizeIndex(raw: unknown): Indice {
    const shipped = unpackShipIndex(raw);
    if (shipped) return shipped;

    if (!raw || typeof raw !== 'object') {
      return { indice: {}, indice_por_punto: {} };
    }

    const obj = raw as { [key: string]: unknown };

    if (
      obj['indice'] &&
      typeof obj['indice'] === 'object' &&
      !Array.isArray(obj['indice'])
    ) {
      const indice = obj['indice'] as Indice['indice'];
      const indice_por_punto =
        obj['indice_por_punto'] &&
        typeof obj['indice_por_punto'] === 'object' &&
        !Array.isArray(obj['indice_por_punto'])
          ? (obj['indice_por_punto'] as Indice['indice_por_punto'])
          : {};
      return { indice, indice_por_punto };
    }

    return {
      indice: obj as Indice['indice'],
      indice_por_punto: {},
    };
  }

  resolveAssetPath(path: string): string {
    const cleaned = path.replace(/^\//, '');
    if (cleaned.startsWith('assets/')) {
      return cleaned;
    }
    return `${CORPUS_ROOT}/${cleaned}`;
  }

  private async getJson<T>(
    url: string,
    opts?: { optional?: boolean },
  ): Promise<T> {
    if (this.readLocalJson) {
      const local = await this.readLocalJson(url);
      if (local !== undefined) return local as T;
    }
    // A work that lives only in the pack is never requested over the network.
    if (this.isPackOwned(url)) {
      if (opts?.optional) return null as T;
      throw new Error(`Paquete de patrística sin archivo: ${url}`);
    }
    if (this.onHttpGet) {
      this.onHttpGet(url);
    }
    return this.httpGet<T>(url);
  }

  private async tryGetJson<T>(url: string): Promise<T | null> {
    try {
      return await this.getJson<T>(url, { optional: true });
    } catch {
      return null;
    }
  }

  /**
   * Prefer ship chunks (chunks.json + c/N.json) so the reader does not
   * JSON.parse a 10–20 MB array. Fall back to content.json (dev / small packs).
   * `from`/`to` are half-open unit indexes; omit both to load every chunk.
   */
  private async loadPackedBody(
    meta: DocumentMeta,
    from?: number,
    to?: number
  ): Promise<{ documento: Article[]; partial: boolean }> {
    const specUrl = this.resolveAssetPath(
      chunksSpecPathFromBody(meta.bodyPath),
    );
    const spec = await this.tryGetJson<BodyChunksSpec>(specUrl);
    if (spec && spec.unitCount > 0) {
      const size =
        spec.chunkSize > 0 ? spec.chunkSize : SHIP_BODY_CHUNK_SIZE;
      const unitCount = spec.unitCount;
      const start = from == null ? 0 : Math.max(0, from);
      const end =
        to == null ? unitCount : Math.min(unitCount, Math.max(start, to));
      const last = Math.max(start, end - 1);
      const fromChunk = chunkIndexForUnit(start, size);
      const toChunk = chunkIndexForUnit(last, size);
      const documento: Article[] = new Array(unitCount);
      for (let c = fromChunk; c <= toChunk; c++) {
        const chunkUrl = this.resolveAssetPath(
          shipChunkPathFromBody(meta.bodyPath, c),
        );
        const raw = await this.getJson<Article[]>(chunkUrl);
        const slice = Array.isArray(raw) ? raw : [];
        for (let i = 0; i < slice.length; i++) {
          const article = slice[i];
          const idx =
            typeof article?.index_array === 'number'
              ? article.index_array
              : c * size + i;
          if (idx >= 0 && idx < unitCount) {
            documento[idx] = article;
            article.index_array = idx;
          }
        }
      }
      const filled = windowIsFilled(documento, 0, unitCount);
      return { documento, partial: !filled };
    }

    const bodyUrl = this.resolveAssetPath(meta.bodyPath);
    const body = await this.getJson<Article[]>(bodyUrl);
    const documento = this.stampIndexArray(
      Array.isArray(body) ? ([...body] as Article[]) : [],
    );
    if (from == null || to == null) {
      return { documento, partial: false };
    }
    const unitCount = Math.max(
      documento.length,
      meta.unitCount || 0,
      to,
    );
    if (documento.length >= unitCount && from <= 0 && to >= unitCount) {
      return { documento, partial: false };
    }
    return { documento, partial: false };
  }

  private matchesMeta(meta: DocumentMeta, id: string): boolean {
    return meta.id === id;
  }

  private remember(loaded: LoadedDocument): void {
    this.cache.set(loaded.meta.id, loaded);
    this.indexCache.set(loaded.meta.id, loaded.indice);
  }

  private stampIndexArray(articles: Article[]): Article[] {
    articles.forEach((article, i) => {
      article.index_array = i;
    });
    return articles;
  }
}
