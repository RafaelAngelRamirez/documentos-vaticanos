import { Component, NgZone, OnDestroy, OnInit } from '@angular/core';
import { Subscription, of } from 'rxjs';
import { catchError, map, switchMap, take } from 'rxjs/operators';
import { BuscadorService, TermsProcessed } from './buscador.service';
import { IndiceDocumentos as DocumentoDatos } from 'src/app/core/corpus/corpus.models';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ArticleInfo } from '../punto/punto/punto.component';
import { displayBody } from 'src/app/core/text/strip-shown-number.logic';
import { stripDiacritics } from 'src/app/core/text/strip-diacritics.js';
import { NavigationService } from 'src/app/services/navigation.service';
import {
  documentIdKey,
  parseDocumentId,
  parseUnitIndex,
} from 'src/app/core/reading/cite';
import {
  CorpusService,
  type OpenedUnit,
} from 'src/app/core/corpus/corpus.service';
import { ReaderPreferencesService } from 'src/app/services/reader-preferences.service';
import {
  parseSearchInput,
  rankUnitsForDocument,
  type RankedUnitHit,
} from 'src/app/core/search/semantic-search.logic';
import {
  DEFAULT_BODY_LOAD_CONCURRENCY,
  DEFAULT_INDEX_LOAD_CONCURRENCY,
} from 'src/app/core/search/search-load.logic';
import { TopicIndexService } from 'src/app/core/search/topic-index.service';
import type { TopicPack } from 'src/app/core/search/topic-pack.models';
import {
  applyTopicBoostIfAny,
  findTopicInPack,
  hitsFromTopicPostings,
  parseTopicQuery,
  type TopicPackQueryLike,
} from 'src/app/core/search/topic-query.logic';
import { ShelfIndexService } from 'src/app/core/search/shelf-index.service';
import {
  parseHybridQuery,
  searchHybrid,
  buildStudyPackage,
  type HybridQuery,
  type HybridResult,
} from 'src/app/core/search/hybrid-search.logic';
import {
  bookSlugForCode,
  parseBibleCites,
} from 'src/app/core/liturgia/bible-cite.logic';
import { ByokSynthesisService } from 'src/app/core/search/byok-synthesis.service';
import {
  BYOK_COPYRIGHT_POLICY,
  type ByokClaim,
} from 'src/app/core/search/byok-synthesis.logic';
import { unitIndexesForPassage } from 'src/app/core/liturgia/cite-map.logic';
import { firstValueFrom } from 'rxjs';
import {
  SHELF_STORAGE_KEY,
  SHELF_OPEN_DOCS,
  SHELF_OPEN_UNITS,
  collectCandidates,
  emptyShelfMessage,
  expandQueryTerms,
  rankShelves,
  resolveEnabledShelves,
  scoreCandidates,
  unitsToOpen,
  visibleShelves,
  type HydratedUnit,
  type ShelfCandidate,
  type ShelfHit,
  type ShelfPackage,
} from 'src/app/core/search/shelf-search.logic';

const PAGE = 50;
/** Unique documents to hydrate for snippets after index-only ranking. */
const SNIPPET_DOC_CAP = 24;
/** Cap ranked hits considered for body hydration. */
const RANK_HYDRATE_HIT_CAP = 80;

/** Fila plana de resultado (diseño 3E: doc · Nº + fragmento). */
export interface SearchRow {
  title: string;
  snippetHtml: string;
  punto: ArticleInfo;
  resultado: ResultadoDeBusqueda;
  /** palabra o lema, según de dónde salió el acierto. */
  mark?: string;
  /** Traducción de estudio, al final de la columna. */
  study?: boolean;
}

export interface ShelfColumnView {
  id: string;
  label: string;
  empty: string;
  alternatives: { term: string; units: number }[];
  rows: SearchRow[];
  more: boolean;
}

@Component({
  standalone: true,
  selector: 'app-buscador',
  templateUrl: './buscador.component.html',
  styleUrls: ['./buscador.component.css'],
  imports: [CommonModule, FormsModule],
})
export class BuscadorComponent implements OnInit, OnDestroy {
  terminos: TermsProcessed = {};

  docs_resultados: ResultadoDeBusqueda[] = [];

  /** Diseño 3E: lista plana de filas. */
  rows: SearchRow[] = [];
  visibleCount = PAGE;

  /** Columnas por estante. La lista plana queda para la búsqueda por punto. */
  shelfMode = false;
  shelfColumns: ShelfColumnView[] = [];
  shelfChips: { id: string; label: string; on: boolean }[] = [];

  loading_docs = false;
  load_error: string | null = null;
  hybridNotice: string | null = null;
  hybridStudyTitle: string | null = null;
  hybridStudyPrompt: string | null = null;
  hybridStudyPassages: { documentId: string; unitIndex: number }[] = [];
  hybridOriginalQuery: string | null = null;
  byokIncludeBible = false;
  byokBusy = false;
  byokError: string | null = null;
  byokWarning: string | null = null;
  byokAbstain = false;
  byokClaims: ByokClaim[] = [];
  readonly byokCopyrightWarning = BYOK_COPYRIGHT_POLICY.warning;
  revertCorrections = false;
  private pendingRevert = false;
  private hybridResult: HybridResult | null = null;
  /**
   * Opt-in: search all manifest locales (heavier). Default false = contentLocale only.
   */
  allLocales = false;
  private sub = new Subscription();
  /** Bumps on each search so in-flight progressive loads can be dropped. */
  private searchGen = 0;
  /** Locale for which topic pack was last requested (avoid duplicate loads). */
  private topicPackLocale: string | null = null;
  private shelfPackages: ShelfPackage[] = [];
  private shelfPackageIds: string[] = [];
  private enabledShelfIds: string[] = [];
  private shelfQueryParts: { term: string; via: 'palabra' | 'lema' }[] = [];
  private shelfLocale = 'es';
  private shelfFolded = '';
  private shelfTexts = new Map<string, HydratedUnit>();
  private hydratedDocs = new Set<string>();
  private hydratedById = new Map<string, DocumentoDatos>();
  /** Unidades que ya se intentaron abrir en esta consulta. */
  private triedUnits = new Set<string>();
  /** Obras cuyo texto ya se está pidiendo. */
  private openingDocs = new Set<string>();
  private shelfVisibleCap: Record<string, number> = {};
  private shelfDocCap = SHELF_OPEN_DOCS;
  /** Si el paquete de estantes no está, se vuelve a la lista por obra. */
  private forceFlat = false;

  constructor(
    public busadorService: BuscadorService,
    private navigationService: NavigationService,
    private corpus: CorpusService,
    private readerPrefs: ReaderPreferencesService,
    private topics: TopicIndexService,
    private shelfIndex: ShelfIndexService,
    private zone: NgZone,
    private byok: ByokSynthesisService,
  ) {}

  ngOnInit(): void {
    // Manifest only on open — progressive locale load on query (PR2a).
    this.loading_docs = true;
    this.sub.add(
      this.corpus.loadManifest().subscribe({
        next: () => {
          this.loading_docs = false;
          this.load_error = null;
        },
        error: (err) => {
          this.loading_docs = false;
          this.load_error =
            err?.message ?? 'No se pudo cargar el catálogo del corpus.';
          console.error(err);
        },
      }),
    );

    // Warm topic pack for content locale once (soft-empty if missing / flag off).
    const locale = this.readerPrefs.resolveContentLocale();
    this.ensureTopicPack(locale);

    this.sub.add(
      this.busadorService.terminos_emit.subscribe((terminos) => {
        this.terminos = terminos;
        this.procesar_busqueda(terminos);
      }),
    );
    // `/buscar?q=…` emite en el constructor del padre antes de este
    // subscribe. EventEmitter no replay: sin esto la caja muestra la
    // consulta y la página se queda en blanco.
    const pending = this.busadorService.terminos;
    if (this.queryPending(pending)) {
      this.terminos = pending;
      this.procesar_busqueda(pending);
    }
  }

  /**
   * La columna se vuelve a armar en cada paquete que llega. La misma id
   * conserva el nodo: si no, la fila visible se desconecta a media medición.
   */
  trackColumn(_index: number, column: ShelfColumnView): string {
    return column.id;
  }

  /** Obra + unidad. El objeto de la fila es nuevo; el nodo que se lee, no. */
  trackRow(_index: number, row: SearchRow): string {
    const doc = row.resultado?.doc;
    const docId = (doc?.id || doc?.nombre || row.title || '').trim();
    const unit = row.punto?.article?.index_array;
    const mark = row.mark || '';
    const study = row.study ? '1' : '0';
    return `${docId}:${unit ?? ''}:${mark}:${study}`;
  }

  /** True when the service already holds a query the child must paint. */
  private queryPending(terminos: TermsProcessed | null | undefined): boolean {
    if (!terminos) return false;
    if (terminos.mode === 'topic' && terminos.topicSlug) return true;
    if ((terminos.contentTerms?.length ?? 0) > 0) return true;
    if ((terminos.terminos?.length ?? 0) > 0) return true;
    if ((terminos.puntos?.length ?? 0) > 0) return true;
    const raw = (terminos.rawQuery || '').trim();
    return raw.length > 0;
  }

  /** Subscribe loadPack once per locale (shareReplay inside service). */
  private ensureTopicPack(locale: string): void {
    if (!this.topics.featureEnabled) return;
    const loc = (locale || 'es').trim().toLowerCase().split(/[-_]/)[0] || 'es';
    if (this.topicPackLocale === loc && this.topics.isReady(loc)) return;
    this.topicPackLocale = loc;
    this.sub.add(
      this.topics.loadPack(loc).pipe(catchError(() => of(null))).subscribe(),
    );
  }

  ngOnDestroy(): void {
    this.searchGen++;
    this.sub.unsubscribe();
  }

  get hasQuery(): boolean {
    return Boolean(
      (this.terminos.terminos && this.terminos.terminos.length) ||
        (this.terminos.puntos && this.terminos.puntos.length)
    );
  }

  get visibleRows(): SearchRow[] {
    return this.rows.slice(0, this.visibleCount);
  }

  get remaining(): number {
    return Math.max(0, this.rows.length - this.visibleCount);
  }

  /** «14 resultados en 5 documentos», o pasajes por estante. */
  get countLabel(): string {
    if (this.shelfMode) {
      const total = this.shelfColumns.reduce((n, col) => n + col.rows.length, 0);
      const shelves = this.shelfColumns.filter((col) => col.rows.length).length;
      const res = total === 1 ? 'pasaje' : 'pasajes';
      const est = shelves === 1 ? 'estante' : 'estantes';
      return `${total} ${res} en ${shelves} ${est}`;
    }
    const total = this.rows.length;
    const docs = this.docs_resultados.filter((r) => r.puntos.length > 0).length;
    const res = total === 1 ? 'resultado' : 'resultados';
    const dcs = docs === 1 ? 'documento' : 'documentos';
    return `${total} ${res} en ${docs} ${dcs}`;
  }

  showMore(): void {
    this.visibleCount += PAGE;
  }

  toggleShelf(id: string): void {
    const wasOn = this.enabledShelfIds.includes(id);
    this.enabledShelfIds = wasOn
      ? this.enabledShelfIds.filter((shelf) => shelf !== id)
      : [...this.enabledShelfIds, id];
    this.shelfChips = this.shelfChips.map((chip) =>
      chip.id === id ? { ...chip, on: !wasOn } : chip,
    );
    this.persistShelves();
    if (id === 'padres' && !wasOn && !this.shelfPackages.some((pkg) => pkg.packageId === 'padres')) {
      this.loadPadresThenPaint();
      return;
    }
    this.paintShelves(this.searchGen);
  }

  showMoreShelf(id: string): void {
    this.shelfVisibleCap[id] = (this.shelfVisibleCap[id] || 3) + 3;
    this.shelfDocCap += 8;
    this.paintShelves(this.searchGen);
  }

  revertHybridQuery(): void {
    this.pendingRevert = true;
    const original = this.hybridOriginalQuery;
    if (original) this.busadorService.buscar(original);
  }

  private applyHybridLayer(packages: ShelfPackage[], myGen: number): void {
    if (myGen !== this.searchGen) return;
    const raw = this.hybridOriginalQuery || '';
    if (!raw || !packages.length) return;
    const result = searchHybrid(raw, {
      packages,
      locale: this.shelfLocale,
      shelves: this.enabledShelfIds,
      revertCorrections: this.revertCorrections,
    });
    this.hybridResult = result;
    this.hybridNotice = result.notice;
    if (result.searchTerms.length) {
      this.shelfQueryParts = expandQueryTerms(
        result.searchTerms,
        this.shelfLocale,
      );
    }
    if (result.studyMode) {
      const pack = buildStudyPackage(result);
      this.hybridStudyTitle = pack.title;
      this.hybridStudyPrompt = pack.prompt;
      this.hybridStudyPassages = pack.passages.map((row) => ({
        documentId: row.documentId,
        unitIndex: row.unitIndex,
      }));
    }
  }

  async requestByokSynthesis(): Promise<void> {
    if (!this.hybridStudyPassages.length || this.byokBusy) return;
    this.byokBusy = true;
    this.byokError = null;
    this.byokAbstain = false;
    this.byokClaims = [];
    const result = await this.byok.run(
      this.hybridOriginalQuery || '',
      this.hybridStudyPassages,
      { includeBible: this.byokIncludeBible },
    );
    this.byokBusy = false;
    this.byokWarning = result.warning;
    this.byokError = result.error;
    this.byokAbstain = !!result.synthesis?.abstain;
    this.byokClaims = result.synthesis?.claims || [];
  }

  openByokClaim(claim: ByokClaim): void {
    const [documentId, unitRaw] = String(claim.passageId || '').split('#');
    const id = parseDocumentId(documentId);
    const unit = parseUnitIndex(Number(unitRaw));
    if (!id || unit == null) return;
    this.navigationService.openReading(documentIdKey(id), {
      unitIndex: unit,
      stack: 'clear',
    });
  }

  private async openHybridCitation(
    preview: HybridQuery,
    myGen: number,
  ): Promise<void> {
    const cite = preview.citation;
    if (!cite) return;
    this.loading_docs = true;
    try {
      let unitIndex = cite.unitIndex;
      if (cite.documentId === 'bible-pueblo-de-dios-es') {
        const map = await firstValueFrom(
          this.corpus.ensureCiteMap(cite.documentId),
        );
        const passages = parseBibleCites(cite.raw);
        const indexes =
          map && passages?.[0] ? unitIndexesForPassage(map, passages[0]) : [];
        unitIndex = indexes[0] ?? null;
        if (unitIndex == null) {
          unitIndex = await this.bibleUnitFromBody(cite.raw);
        }
      } else {
        const numbered = cite.label.match(/(\d+)\s*$/);
        const n = numbered ? Number(numbered[1]) : NaN;
        if (Number.isInteger(n)) {
          const indexed = await firstValueFrom(
            this.corpus.ensureIndex(cite.documentId),
          );
          const points = indexed?.indice?.indice_por_punto || {};
          for (const [idx, point] of Object.entries(points)) {
            if (Number(point) === n) {
              unitIndex = Number(idx);
              break;
            }
          }
        }
      }
      if (myGen !== this.searchGen) return;
      this.loading_docs = false;
      if (unitIndex == null) {
        this.load_error = `No está en el corpus local: ${cite.label}`;
        return;
      }
      const id = parseDocumentId(cite.documentId);
      const unit = parseUnitIndex(unitIndex);
      if (!id || unit == null) return;
      this.navigationService.openReading(documentIdKey(id), {
        unitIndex: unit,
        stack: 'clear',
      });
    } catch (err) {
      if (myGen !== this.searchGen) return;
      this.loading_docs = false;
      this.load_error =
        err instanceof Error ? err.message : 'No se pudo abrir la cita.';
    }
  }

  /** Paquete sin cite-map: el cuerpo todavía trae `biblia`. */
  private async bibleUnitFromBody(raw: string): Promise<number | null> {
    const passages = parseBibleCites(raw);
    const passage = passages?.[0];
    const span = passage?.spans[0];
    const slug = passage ? bookSlugForCode(passage.code) : null;
    if (!slug || !span || span.start == null) return null;
    const loaded = await firstValueFrom(
      this.corpus.ensureLoaded('bible-pueblo-de-dios-es'),
    );
    const units = loaded?.documento || [];
    for (let i = 0; i < units.length; i++) {
      const bib = units[i]?.biblia;
      if (
        bib?.libro === slug &&
        String(bib.capitulo ?? '') === String(span.chapter) &&
        Number(bib.versiculo) === span.start
      ) {
        return i;
      }
    }
    return null;
  }

  searchAlternative(term: string): void {
    const control = this.busadorService.global_control_search_input;
    if (control) control.setValue(term, { emitEvent: false });
    this.busadorService.buscar(term);
  }

  openRow(row: SearchRow): void {
    const id = parseDocumentId(row.resultado.doc.id);
    const unitIndex = parseUnitIndex(row.punto.article.index_array);
    if (!id || unitIndex == null) return;
    this.navigationService.openReading(documentIdKey(id), {
      unitIndex,
      stack: 'clear',
      highlight: row.punto.terms_pure ?? [],
    });
  }

  displayTitle(r: ResultadoDeBusqueda): string {
    return (
      r.doc.title ||
      r.doc.nombre ||
      this.corpus.getMeta(r.doc.id || '')?.title ||
      r.doc.id ||
      'Documento'
    );
  }

  shortLabel(r: ResultadoDeBusqueda): string {
    const base =
      r.doc.shortTitle ||
      this.corpus.getMeta(r.doc.id || '')?.shortTitle ||
      this.displayTitle(r);
    const loc =
      r.doc.locale || this.corpus.getMeta(r.doc.id || '')?.locale || '';
    if (!loc) return base;
    return `${base} · ${CorpusService.localeLabel(loc)}`;
  }

  procesar_busqueda(terminos: TermsProcessed) {
    const raw =
      terminos.rawQuery ??
      [
        ...(terminos.terminos ?? []),
        ...(terminos.puntos ?? []).map((p) => `.${p}`),
      ].join(', ');
    this.hybridNotice = null;
    this.hybridStudyTitle = null;
    this.hybridStudyPrompt = null;
    this.hybridStudyPassages = [];
    this.byokError = null;
    this.byokWarning = null;
    this.byokAbstain = false;
    this.byokClaims = [];
    this.hybridResult = null;
    this.hybridOriginalQuery = raw;
    this.revertCorrections = this.pendingRevert;
    this.pendingRevert = false;
    const topicQ = parseTopicQuery(raw, {
      mode: terminos.mode,
      slug: terminos.topicSlug,
    });
    const isTopicMode = topicQ.mode === 'topic' && !!topicQ.slug;

    const lexicalSource =
      isTopicMode && topicQ.lexicalRaw
        ? topicQ.lexicalRaw
        : isTopicMode
          ? topicQ.slug!
          : raw;

    const parsed =
      !isTopicMode && (terminos.contentTerms != null || terminos.puntos != null)
        ? {
            empty: !(
              (terminos.contentTerms?.length ?? 0) > 0 ||
              (terminos.puntos?.length ?? 0) > 0 ||
              (terminos.terminos?.length ?? 0) > 0
            ),
            phrases: terminos.terminos ?? [],
            contentTerms:
              terminos.contentTerms ??
              parseSearchInput(raw).contentTerms,
            points: terminos.puntos ?? [],
          }
        : parseSearchInput(lexicalSource);

    this.docs_resultados = [];
    const localeEarly = this.readerPrefs.resolveContentLocale();
    if (!isTopicMode) {
      const preview = parseHybridQuery(raw, {
        packages: this.shelfPackages,
        locale: localeEarly,
        revertCorrections: this.revertCorrections,
      });
      if (preview.citation) {
        const myGen = ++this.searchGen;
        this.loading_docs = true;
        this.load_error = null;
        if (preview.studyMode) {
          this.hybridNotice =
            'Modo estudio: «análisis» no es término de búsqueda.';
        }
        void this.openHybridCitation(preview, myGen);
        return;
      }
      if (preview.studyMode && preview.searchText) {
        const rest = parseSearchInput(preview.searchText);
        if ((rest.contentTerms?.length ?? 0) > 0) {
          parsed.phrases = rest.phrases;
          parsed.contentTerms = rest.contentTerms;
          parsed.points = rest.points;
          parsed.empty = rest.empty;
        }
        this.hybridNotice =
          'Modo estudio: «análisis» no es término de búsqueda.';
      }
    }

    if (parsed.empty && !isTopicMode) {
      this.searchGen++;
      this.loading_docs = false;
      this.shelfMode = false;
      this.shelfColumns = [];
      this.buildRows();
      return;
    }

    const myGen = ++this.searchGen;
    this.loading_docs = true;
    this.load_error = null;
    const locale = this.readerPrefs.resolveContentLocale();
    this.ensureTopicPack(locale);

    // Shelves are lexical-only. `tema:` / mode=topic goes to the topic index;
    // any `.12` / point clause keeps the per-work index + point filter.
    const hasPoints = (parsed.points?.length ?? 0) > 0;
    if (
      !this.forceFlat &&
      !this.allLocales &&
      !isTopicMode &&
      !hasPoints &&
      (parsed.contentTerms?.length ?? 0) > 0
    ) {
      this.searchShelves(parsed, locale, myGen);
      return;
    }
    this.forceFlat = false;
    this.shelfMode = false;

    // Topic pack (optional) + index load; soft-empty pack never blocks search.
    const pack$ = this.topics.featureEnabled
      ? this.topics.loadPack(locale).pipe(
          take(1),
          catchError(() => of(null as TopicPack | null)),
        )
      : of(null as TopicPack | null);

    this.sub.add(
      pack$
        .pipe(
          switchMap((pack) =>
            this.corpus
              .ensureIndexForLocale(locale, {
                allLocales: this.allLocales,
                concurrency: DEFAULT_INDEX_LOAD_CONCURRENCY,
                isCancelled: () => myGen !== this.searchGen,
              })
              .pipe(map((indexDocs) => ({ pack, indexDocs }))),
          ),
        )
        .subscribe({
          next: ({ pack, indexDocs }) => {
            if (myGen !== this.searchGen) return;
            if (isTopicMode && topicQ.slug) {
              this.rankTopicThenHydrate(
                indexDocs,
                pack,
                topicQ.slug,
                parsed,
                myGen,
              );
              return;
            }
            this.rankThenHydrate(indexDocs, parsed, pack, myGen);
          },
          error: (err) => {
            if (myGen !== this.searchGen) return;
            this.loading_docs = false;
            this.load_error =
              err?.message ?? 'No se pudieron cargar índices para buscar.';
            this.docs_resultados = [];
            this.rows = [];
            console.error(err);
          },
        }),
    );
  }

  /**
   * Thematic mode: rank by topic postings; soft-fall back to lexical if empty.
   */
  private rankTopicThenHydrate(
    indexDocs: DocumentoDatos[],
    pack: TopicPack | null,
    slug: string,
    parsed: {
      empty: boolean;
      phrases: string[];
      contentTerms: string[];
      points: number[];
    },
    myGen: number,
  ): void {
    const byId = new Map<string, DocumentoDatos>();
    for (const doc of indexDocs) {
      const id = doc.id || doc.nombre || '';
      if (id) byId.set(id, doc);
    }

    const packLike = pack as TopicPackQueryLike | null;
    const topicHits = hitsFromTopicPostings(
      packLike,
      slug,
      RANK_HYDRATE_HIT_CAP,
    );

    if (!topicHits.length) {
      // Soft-degrade: lexical on topic label / slug when postings empty.
      const topic = findTopicInPack(packLike, slug);
      const fallbackQ = topic?.label || slug;
      const fallbackParsed = parseSearchInput(fallbackQ);
      if (!fallbackParsed.empty) {
        this.rankThenHydrate(indexDocs, fallbackParsed, pack, myGen);
        return;
      }
      if (myGen !== this.searchGen) return;
      this.loading_docs = false;
      this.docs_resultados = [];
      this.rows = [];
      return;
    }

    const rankedAll: { hit: RankedUnitHit; doc: DocumentoDatos }[] = [];
    for (const th of topicHits) {
      const doc = byId.get(th.documentId);
      if (!doc) continue;
      rankedAll.push({
        hit: {
          documentId: th.documentId,
          unitIndex: th.unitIndex,
          consecutivo: th.consecutivo,
          score: th.score,
          matchedTerms: th.matchedTerms ?? [slug],
          highlightTerms: th.highlightTerms ?? [slug],
        },
        doc,
      });
    }

    if (!rankedAll.length) {
      // Postings point at docs outside locale index scope — fall back lexical.
      const topic = findTopicInPack(packLike, slug);
      const fallbackParsed = parseSearchInput(topic?.label || slug);
      if (!fallbackParsed.empty) {
        this.rankThenHydrate(indexDocs, fallbackParsed, pack, myGen);
        return;
      }
      if (myGen !== this.searchGen) return;
      this.loading_docs = false;
      this.docs_resultados = [];
      this.rows = [];
      return;
    }

    this.hydrateRankedHits(
      rankedAll,
      byId,
      parsed,
      pack,
      myGen,
      /* skipLexicalRerank */ true,
    );
  }

  /**
   * Index-only rank → optional topic boost → ensureLoaded top-N docs (snippets).
   */
  private rankThenHydrate(
    indexDocs: DocumentoDatos[],
    parsed: {
      empty: boolean;
      phrases: string[];
      contentTerms: string[];
      points: number[];
    },
    pack: TopicPack | null,
    myGen: number,
  ): void {
    const rankedAll: { hit: RankedUnitHit; doc: DocumentoDatos }[] = [];
    const byId = new Map<string, DocumentoDatos>();

    for (const doc of indexDocs) {
      const documentId = doc.id || doc.nombre || '';
      if (documentId) byId.set(documentId, doc);
      const hits = rankUnitsForDocument(
        {
          documentId,
          index: doc.indice,
          units: [], // body lazy — phrase bonus deferred until hydrate
        },
        parsed,
      );
      for (const hit of hits) {
        rankedAll.push({ hit, doc });
      }
    }

    rankedAll.sort(
      (a, b) =>
        b.hit.score - a.hit.score ||
        a.hit.documentId.localeCompare(b.hit.documentId) ||
        a.hit.unitIndex - b.hit.unitIndex,
    );

    // PR5: soft topic boost after lexical rank (no-op when pack empty).
    const boostIn = rankedAll.map((r) => r.hit);
    const { hits: boostedHits, boosted } = applyTopicBoostIfAny(
      boostIn,
      pack as TopicPackQueryLike | null,
      parsed.contentTerms,
    );
    if (boosted) {
      const docByKey = new Map(
        rankedAll.map((r) => [`${r.hit.documentId}:${r.hit.unitIndex}`, r.doc]),
      );
      rankedAll.length = 0;
      for (const hit of boostedHits) {
        const doc = docByKey.get(`${hit.documentId}:${hit.unitIndex}`);
        if (doc) rankedAll.push({ hit: hit as RankedUnitHit, doc });
      }
    }

    this.hydrateRankedHits(rankedAll, byId, parsed, pack, myGen, false);
  }

  /**
   * Body-hydrate unique docs among top hits; optional phrase re-rank on hydrated packs.
   */
  private hydrateRankedHits(
    rankedAll: { hit: RankedUnitHit; doc: DocumentoDatos }[],
    byId: Map<string, DocumentoDatos>,
    parsed: {
      empty: boolean;
      phrases: string[];
      contentTerms: string[];
      points: number[];
    },
    pack: TopicPack | null,
    myGen: number,
    skipLexicalRerank: boolean,
  ): void {
    const topSlice = rankedAll.slice(0, RANK_HYDRATE_HIT_CAP);
    const hydrateIds: string[] = [];
    const seen = new Set<string>();
    for (const { hit } of topSlice) {
      if (seen.has(hit.documentId)) continue;
      seen.add(hit.documentId);
      hydrateIds.push(hit.documentId);
      if (hydrateIds.length >= SNIPPET_DOC_CAP) break;
    }

    if (!hydrateIds.length) {
      if (myGen !== this.searchGen) return;
      this.loading_docs = false;
      this.docs_resultados = [];
      this.rows = [];
      return;
    }

    this.sub.add(
      this.corpus
        .ensureLoadedMany(hydrateIds, {
          concurrency: DEFAULT_BODY_LOAD_CONCURRENCY,
          isCancelled: () => myGen !== this.searchGen,
        })
        .subscribe({
          next: (fullDocs) => {
            if (myGen !== this.searchGen) return;
            this.loading_docs = false;
            for (const d of fullDocs) {
              const id = d.id || d.nombre || '';
              if (id) byId.set(id, d);
            }

            if (skipLexicalRerank) {
              // Topic mode: keep posting scores; only refresh doc refs for snippets.
              const refreshed: { hit: RankedUnitHit; doc: DocumentoDatos }[] =
                [];
              for (const row of topSlice) {
                const doc = byId.get(row.hit.documentId) ?? row.doc;
                refreshed.push({ hit: row.hit, doc });
              }
              this.applyRankingFromHits(refreshed, parsed.contentTerms);
              return;
            }

            // Re-rank hydrated docs with bodies for phrase bonus on those packs.
            const reRanked: { hit: RankedUnitHit; doc: DocumentoDatos }[] = [];
            for (const id of hydrateIds) {
              const doc = byId.get(id);
              if (!doc) continue;
              const hits = rankUnitsForDocument(
                {
                  documentId: id,
                  index: doc.indice,
                  units: doc.documento,
                },
                parsed,
              );
              for (const hit of hits) {
                reRanked.push({ hit, doc });
              }
            }
            // Keep non-hydrated index-only hits after hydrated ones if needed.
            const hydratedSet = new Set(hydrateIds);
            for (const row of rankedAll) {
              if (!hydratedSet.has(row.hit.documentId)) {
                reRanked.push(row);
              }
            }
            reRanked.sort(
              (a, b) =>
                b.hit.score - a.hit.score ||
                a.hit.documentId.localeCompare(b.hit.documentId) ||
                a.hit.unitIndex - b.hit.unitIndex,
            );
            // Re-apply topic boost after body re-rank (scores may change).
            const boostIn = reRanked.map((r) => r.hit);
            const { hits: boostedHits } = applyTopicBoostIfAny(
              boostIn,
              pack as TopicPackQueryLike | null,
              parsed.contentTerms,
            );
            const docByKey = new Map(
              reRanked.map((r) => [
                `${r.hit.documentId}:${r.hit.unitIndex}`,
                r.doc,
              ]),
            );
            const finalRows: { hit: RankedUnitHit; doc: DocumentoDatos }[] =
              [];
            for (const hit of boostedHits) {
              const doc = docByKey.get(`${hit.documentId}:${hit.unitIndex}`);
              if (doc) finalRows.push({ hit: hit as RankedUnitHit, doc });
            }
            this.applyRankingFromHits(finalRows, parsed.contentTerms);
          },
          error: (err) => {
            if (myGen !== this.searchGen) return;
            // Degrade: show index-only rows without snippets.
            this.loading_docs = false;
            this.applyRankingFromHits(topSlice, parsed.contentTerms);
            console.warn('snippet hydrate failed; index-only results', err);
          },
        }),
    );
  }

  /** Group ranked hits into docs_resultados + flat 3E rows. */
  private applyRankingFromHits(
    rankedAll: { hit: RankedUnitHit; doc: DocumentoDatos }[],
    fallbackTerms: string[],
  ): void {
    const byDoc = new Map<DocumentoDatos, RankedUnitHit[]>();
    const docOrder: DocumentoDatos[] = [];
    for (const { hit, doc } of rankedAll) {
      if (!byDoc.has(doc)) {
        byDoc.set(doc, []);
        docOrder.push(doc);
      }
      byDoc.get(doc)!.push(hit);
    }

    this.docs_resultados = [];
    for (const doc of docOrder) {
      const hits = byDoc.get(doc) ?? [];
      const puntos_completos = hits
        .map((hit) => {
          const article = doc.documento?.[hit.unitIndex];
          if (!article) {
            // Index-only hit without body: synthetic stub for navigation.
            const stub = {
              index_array: hit.unitIndex,
              consecutivo: hit.consecutivo || String(hit.unitIndex),
              contenido: '',
            };
            const terms_pure =
              hit.highlightTerms.length > 0
                ? hit.highlightTerms
                : fallbackTerms;
            return {
              article: stub,
              terms_pure,
            } as ArticleInfo;
          }
          const terms_pure =
            hit.highlightTerms.length > 0
              ? hit.highlightTerms
              : fallbackTerms;
          return { article, terms_pure } as ArticleInfo;
        })
        .filter((x): x is ArticleInfo => !!x);

      this.docs_resultados.push({
        doc,
        puntos: puntos_completos,
        puntos_paginados: puntos_completos,
      });
    }

    this.buildRowsFromRanked(rankedAll, fallbackTerms);
  }

  /**
   * Flat 3E rows in global relatedness order (not per-document bag order).
   */
  private buildRowsFromRanked(
    rankedAll: { hit: RankedUnitHit; doc: DocumentoDatos }[],
    fallbackTerms: string[],
  ): void {
    const rows: SearchRow[] = [];
    for (const { hit, doc } of rankedAll) {
      const article = doc.documento[hit.unitIndex];
      if (!article) continue;
      const terms =
        hit.highlightTerms.length > 0 ? hit.highlightTerms : fallbackTerms;
      const punto = { article, terms_pure: terms } as ArticleInfo;
      const resultado: ResultadoDeBusqueda = {
        doc,
        puntos: [punto],
        puntos_paginados: [punto],
      };
      const docLabel = this.shortLabel(resultado);
      const unidad =
        article.biblia?.consecutivo_versiculo ||
        (article.consecutivo && article.consecutivo !== 'no-encontrado'
          ? article.consecutivo
          : String((article.index_array ?? hit.unitIndex) + 1));
      rows.push({
        title: `${docLabel} · Nº ${unidad}`,
        snippetHtml: this.buildSnippet(displayBody(article), terms),
        punto,
        resultado,
      });
    }
    this.rows = rows;
    this.visibleCount = PAGE;
  }

  /** Aplana los resultados por documento en filas del diseño 3E. */
  private buildRows(): void {
    const rows: SearchRow[] = [];
    for (const resultado of this.docs_resultados) {
      const docLabel = this.shortLabel(resultado);
      for (const punto of resultado.puntos) {
        const art = punto.article;
        const unidad =
          art.biblia?.consecutivo_versiculo ||
          (art.consecutivo && art.consecutivo !== 'no-encontrado'
            ? art.consecutivo
            : String((art.index_array ?? 0) + 1));
        rows.push({
          title: `${docLabel} · Nº ${unidad}`,
          snippetHtml: this.buildSnippet(
            displayBody(art),
            punto.terms_pure ?? []
          ),
          punto,
          resultado,
        });
      }
    }
    this.rows = rows;
    this.visibleCount = PAGE;
  }

  /**
   * Fragmento con término resaltado (diseño 3E). Los rangos se calculan
   * sobre el texto plano y cada tramo se escapa por separado, de modo que
   * el HTML resultante solo contiene nuestros <b class="hl">.
   */
  private buildSnippet(contenido: string, terms: string[]): string {
    const raw = contenido
      .replace(/\[\+\[\d+\]\+\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const fold = (s: string) => stripDiacritics(s).toLowerCase();
    const foldedRaw = fold(raw);

    let firstIdx = -1;
    let firstLen = 0;
    for (const t of terms) {
      const ft = fold(t);
      if (!ft) continue;
      const i = foldedRaw.indexOf(ft);
      if (i >= 0 && (firstIdx < 0 || i < firstIdx)) {
        firstIdx = i;
        firstLen = ft.length;
      }
    }

    let start = 0;
    let end = Math.min(raw.length, 170);
    if (firstIdx >= 0) {
      start = Math.max(0, firstIdx - 70);
      end = Math.min(raw.length, firstIdx + firstLen + 100);
    }
    const slice = raw.slice(start, end);
    const foldedSlice = foldedRaw.slice(start, end);

    type R = { s: number; e: number };
    const ranges: R[] = [];
    for (const t of terms) {
      const ft = fold(t);
      if (!ft) continue;
      let from = 0;
      while (from < foldedSlice.length) {
        const i = foldedSlice.indexOf(ft, from);
        if (i < 0) break;
        ranges.push({ s: i, e: i + ft.length });
        from = i + ft.length;
      }
    }
    ranges.sort((a, b) => a.s - b.s || b.e - a.e);
    const merged: R[] = [];
    for (const r of ranges) {
      const last = merged[merged.length - 1];
      if (last && r.s < last.e) {
        last.e = Math.max(last.e, r.e);
      } else {
        merged.push({ ...r });
      }
    }

    let html = '';
    let cursor = 0;
    for (const r of merged) {
      html += this.escapeHtml(slice.slice(cursor, r.s));
      html += '<b class="hl">' + this.escapeHtml(slice.slice(r.s, r.e)) + '</b>';
      cursor = r.e;
    }
    html += this.escapeHtml(slice.slice(cursor));

    const pre = start > 0 ? '…' : '';
    const post = end < raw.length ? '…' : '';
    return `${pre}${html}${post}`;
  }

  private escapeHtml(text: string): string {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  private searchShelves(
    parsed: { contentTerms: string[] },
    locale: string,
    myGen: number,
  ): void {
    this.shelfMode = true;
    this.rows = [];
    this.shelfColumns = [];
    this.shelfTexts.clear();
    this.hydratedDocs.clear();
    this.hydratedById.clear();
    this.triedUnits.clear();
    this.openingDocs.clear();
    this.shelfVisibleCap = {};
    this.shelfDocCap = SHELF_OPEN_DOCS;
    this.shelfLocale =
      (locale || 'es').trim().toLowerCase().split(/[-_]/)[0] || 'es';
    this.shelfFolded = parsed.contentTerms[0] || '';
    this.shelfQueryParts = expandQueryTerms(
      parsed.contentTerms,
      this.shelfLocale,
    );
    this.sub.add(
      this.shelfIndex.manifest(this.shelfLocale).subscribe({
        next: (manifest) => {
          if (myGen !== this.searchGen) return;
          const entries = manifest?.packages || [];
          if (!entries.length) {
            this.fallBackToDocumentIndex();
            return;
          }
          this.shelfPackageIds = entries.map((entry) => entry.id);
          this.enabledShelfIds = this.readShelfPrefs(this.shelfPackageIds);
          this.shelfChips = visibleShelves(this.shelfPackageIds).map((shelf) => ({
            id: shelf.id,
            label: shelf.label,
            on: this.enabledShelfIds.includes(shelf.id),
          }));
          const base = entries.find((entry) => entry.id === 'base');
          if (!base) {
            this.fallBackToDocumentIndex();
            return;
          }
          const padres = this.enabledShelfIds.includes('padres')
            ? entries.find((entry) => entry.id === 'padres')
            : undefined;
          const paintPackages = (packages: ShelfPackage[]) => {
            if (myGen !== this.searchGen) return;
            this.shelfPackages = packages;
            this.applyHybridLayer(packages, myGen);
            this.paintShelves(myGen);
          };
          this.sub.add(
            this.shelfIndex.load(this.shelfLocale, base.id, base.file).subscribe({
              next: (basePkg) => {
                if (myGen !== this.searchGen) return;
                if (!basePkg) {
                  this.fallBackToDocumentIndex();
                  return;
                }
                paintPackages([basePkg]);
                if (!padres) return;
                this.sub.add(
                  this.shelfIndex
                    .load(this.shelfLocale, padres.id, padres.file)
                    .subscribe((padresPkg) => {
                      if (myGen !== this.searchGen || !padresPkg) return;
                      paintPackages([basePkg, padresPkg]);
                    }),
                );
              },
              error: () => {
                if (myGen !== this.searchGen) return;
                this.fallBackToDocumentIndex();
              },
            }),
          );
        },
        error: () => {
          if (myGen !== this.searchGen) return;
          this.fallBackToDocumentIndex();
        },
      }),
    );
  }

  private fallBackToDocumentIndex(): void {
    this.forceFlat = true;
    this.shelfMode = false;
    this.shelfColumns = [];
    this.procesar_busqueda(this.terminos);
  }

  private loadPadresThenPaint(): void {
    const myGen = this.searchGen;
    this.sub.add(
      this.shelfIndex.manifest(this.shelfLocale).subscribe((manifest) => {
        const entry = manifest?.packages?.find((pkg) => pkg.id === 'padres');
        if (!entry) {
          this.paintShelves(myGen);
          return;
        }
        this.sub.add(
          this.shelfIndex.load(this.shelfLocale, entry.id, entry.file).subscribe((pkg) => {
            if (myGen !== this.searchGen || !pkg) return;
            if (!this.shelfPackages.some((have) => have.packageId === 'padres')) {
              this.shelfPackages = [...this.shelfPackages, pkg];
            }
            this.paintShelves(myGen);
          }),
        );
      }),
    );
  }

  private paintShelves(myGen: number): void {
    if (myGen !== this.searchGen) return;
    const shelves = this.enabledShelfIds;
    const candidates = collectCandidates(
      this.shelfPackages,
      this.shelfQueryParts,
      shelves,
    );
    const widest = shelves.reduce(
      (n, id) => Math.max(n, this.shelfVisibleCap[id] || 3),
      3,
    );
    const open = unitsToOpen(candidates, shelves, {
      maxDocsPerShelf: this.shelfDocCap,
      maxUnitsPerDoc: Math.max(SHELF_OPEN_UNITS, widest * 2),
    });
    const hybridOpen = (this.hybridResult?.hits || []).slice(0, 24).map((hit) => ({
      documentId: hit.documentId,
      unitIndex: hit.unitIndex,
    }));
    const missing = [...open, ...hybridOpen].filter((hit) => {
      const key = `${hit.documentId}:${hit.unitIndex}`;
      if (this.shelfTexts.has(key) || this.triedUnits.has(key)) return false;
      return !this.openingDocs.has(hit.documentId);
    });
    if (!missing.length) {
      this.applyShelfPaint(candidates, shelves, myGen);
      return;
    }
    for (const hit of missing) this.openingDocs.add(hit.documentId);
    if (!this.rows.length) this.loading_docs = true;
    const finishDoc = (documentId: string, units: OpenedUnit[]) => {
      this.zone.run(() => {
        if (myGen !== this.searchGen) return;
        this.openingDocs.delete(documentId);
        for (const unit of units) this.rememberShelfUnit(unit);
        for (const hit of missing) {
          if (hit.documentId === documentId) {
            this.triedUnits.add(`${hit.documentId}:${hit.unitIndex}`);
          }
        }
        if (this.shelfTexts.size) this.repaintShelves(myGen);
      });
    };
    this.sub.add(
      this.corpus
        .ensureUnitTexts(
          missing.map((hit) => ({
            documentId: hit.documentId,
            unitIndex: hit.unitIndex,
          })),
          {
            concurrency: DEFAULT_BODY_LOAD_CONCURRENCY,
            isCancelled: () => myGen !== this.searchGen,
            onDocument: finishDoc,
          },
        )
        .subscribe({
          next: () => {
            this.zone.run(() => {
              if (myGen !== this.searchGen) return;
              for (const hit of missing) {
                this.openingDocs.delete(hit.documentId);
                this.triedUnits.add(`${hit.documentId}:${hit.unitIndex}`);
              }
              this.repaintShelves(myGen);
            });
          },
          error: () => {
            this.zone.run(() => {
              if (myGen !== this.searchGen) return;
              for (const hit of missing) {
                this.openingDocs.delete(hit.documentId);
                this.triedUnits.add(`${hit.documentId}:${hit.unitIndex}`);
              }
              this.repaintShelves(myGen);
            });
          },
        }),
    );
  }

  /** Vuelve a pintar con los paquetes que ya llegaron, sin tapar filas ya visibles. */
  private repaintShelves(myGen: number): void {
    if (myGen !== this.searchGen) return;
    const shelves = this.enabledShelfIds;
    const candidates = collectCandidates(
      this.shelfPackages,
      this.shelfQueryParts,
      shelves,
    );
    this.applyShelfPaint(candidates, shelves, myGen);
  }

  private rememberShelfUnit(unit: OpenedUnit): void {
    const id = unit.documentId;
    const key = `${id}:${unit.unitIndex}`;
    this.triedUnits.add(key);
    this.hydratedDocs.add(id);
    let shell = this.hydratedById.get(id);
    if (!shell) {
      const meta = unit.meta;
      shell = {
        id,
        nombre: meta.title || meta.shortTitle || id,
        title: meta.title,
        shortTitle: meta.shortTitle,
        locale: meta.locale,
        sourceUrl: meta.sourceUrl,
        documento: [],
        indice: { indice: {}, indice_por_punto: {} },
        partial: true,
      };
      this.hydratedById.set(id, shell);
    }
    const article = unit.article;
    if (article.index_array == null) article.index_array = unit.unitIndex;
    shell.documento[unit.unitIndex] = article;
    this.shelfTexts.set(key, {
      text: article.contenido || '',
      consecutivo: article.consecutivo,
    });
  }

  private applyShelfPaint(
    candidates: ShelfCandidate[],
    shelves: string[],
    myGen: number,
  ): void {
    if (myGen !== this.searchGen) return;
    this.loading_docs = false;
    if (this.hybridResult?.groups[0]?.id === 'interseccion') {
      this.paintHybridGroups(myGen);
      return;
    }
    const scored = scoreCandidates(
      candidates,
      this.shelfPackages,
      this.shelfTexts,
    );
    const hybridScore = new Map(
      (this.hybridResult?.hits || []).map((hit) => [
        `${hit.documentId}:${hit.unitIndex}`,
        hit.score,
      ]),
    );
    if (hybridScore.size) {
      for (const hit of scored) {
        const hybrid = hybridScore.get(`${hit.documentId}:${hit.unitIndex}`);
        if (hybrid != null) hit.score = hybrid;
      }
    }
    const ranked = rankShelves(scored, {
      shelves,
      maxPerDoc: 2,
      maxPerShelf: 9999,
    });
    const labels = new Map(visibleShelves(this.shelfPackageIds).map((shelf) => [shelf.id, shelf.label]));
    const order = visibleShelves(this.shelfPackageIds).map((shelf) => shelf.id);
    const columns: ShelfColumnView[] = [];
    for (const id of order) {
      if (!shelves.includes(id)) continue;
      const column = ranked.find((item) => item.shelf === id);
      const cap = this.shelfVisibleCap[id] || 3;
      const hits = (column?.picked || []).slice(0, cap);
      const rows: SearchRow[] = [];
      for (const hit of hits) {
        const row = this.rowFromShelfHit(hit);
        if (row) rows.push(row);
      }
      const candDocs = new Set(
        candidates.filter((hit) => hit.shelf === id).map((hit) => hit.documentId),
      );
      let loaded = 0;
      for (const docId of candDocs) {
        if (this.hydratedDocs.has(docId)) loaded += 1;
      }
      const empty = emptyShelfMessage(
        id,
        this.shelfFolded,
        this.shelfLocale,
        this.shelfPackageIds,
      );
      columns.push({
        id,
        label: labels.get(id) || id,
        empty: empty.message,
        alternatives: rows.length ? [] : [...empty.alternatives],
        rows,
        more:
          (column?.available || 0) > rows.length || loaded < candDocs.size,
      });
    }
    this.shelfColumns = columns;
    this.rows = columns.flatMap((column) => column.rows);
    this.docs_resultados = columns.flatMap((column) =>
      column.rows.map((row) => row.resultado),
    );
  }

  private paintHybridGroups(myGen: number): void {
    if (myGen !== this.searchGen || !this.hybridResult) return;
    const columns: ShelfColumnView[] = [];
    for (const group of this.hybridResult.groups) {
      const cap = this.shelfVisibleCap[group.id] || 3;
      const rows: SearchRow[] = [];
      for (const hit of group.hits.slice(0, cap)) {
        const row = this.rowFromShelfHit({
          documentId: hit.documentId,
          unitIndex: hit.unitIndex,
          shelf: group.id,
          official: true,
          ai: false,
          toc: false,
          score: hit.score,
          via: hit.via === 'lema' ? 'lema' : 'palabra',
          matchedTerms: this.hybridResult.searchTerms,
        });
        if (row) rows.push(row);
      }
      columns.push({
        id: group.id,
        label: group.label,
        empty: 'No hay pasajes en este grupo.',
        alternatives: [],
        rows,
        more: group.hits.length > rows.length,
      });
    }
    this.shelfColumns = columns;
    this.rows = columns.flatMap((column) => column.rows);
    this.docs_resultados = columns.flatMap((column) =>
      column.rows.map((row) => row.resultado),
    );
  }

  private rowFromShelfHit(hit: ShelfHit): SearchRow | null {
    const doc = this.hydratedById.get(hit.documentId);
    if (!doc) return null;
    const article = doc.documento?.[hit.unitIndex];
    if (!article) return null;
    if (article.index_array == null) article.index_array = hit.unitIndex;
    const terms = hit.matchedTerms.length ? hit.matchedTerms : [this.shelfFolded];
    const punto = { article, terms_pure: terms } as ArticleInfo;
    const resultado: ResultadoDeBusqueda = {
      doc,
      puntos: [punto],
      puntos_paginados: [punto],
    };
    const unidad =
      article.biblia?.consecutivo_versiculo ||
      (article.consecutivo && article.consecutivo !== 'no-encontrado'
        ? article.consecutivo
        : String((article.index_array ?? hit.unitIndex) + 1));
    return {
      title: `${this.shortLabel(resultado)} · Nº ${unidad}`,
      snippetHtml: this.buildSnippet(displayBody(article), terms),
      punto,
      resultado,
      mark: hit.via === 'lema' ? 'lema' : 'palabra',
      study: hit.ai === true,
    };
  }

  private readShelfPrefs(packageIds: string[]): string[] {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(SHELF_STORAGE_KEY);
    } catch {
      raw = null;
    }
    return resolveEnabledShelves(raw, packageIds);
  }

  private persistShelves(): void {
    try {
      localStorage.setItem(
        SHELF_STORAGE_KEY,
        JSON.stringify(this.enabledShelfIds),
      );
    } catch {
      /* el aparato puede negar el almacén */
    }
  }

  buscar_por_valor_una_llave(
    valor: number,
    objeto: { [key: number]: number | null }
  ) {
    for (const llave in objeto) {
      const llave_num = parseInt(llave, 10);
      if (objeto.hasOwnProperty(llave_num) && objeto[llave_num] === valor)
        return llave_num;
    }
    return undefined;
  }
}

export interface ResultadoDeBusqueda {
  doc: DocumentoDatos;
  puntos: ArticleInfo[];
  puntos_paginados: ArticleInfo[];
}
