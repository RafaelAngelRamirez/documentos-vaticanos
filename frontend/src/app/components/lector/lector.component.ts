import {
  Component,
  ElementRef,
  NgZone,
  OnDestroy,
  OnInit,
  ViewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  ActivatedRoute,
  NavigationCancel,
  NavigationError,
  NavigationStart,
  Router,
} from '@angular/router';
import { Subscription, combineLatest, firstValueFrom } from 'rxjs';
import { IndiceDocumentos } from 'src/app/core/corpus/corpus.models';
import { BackService } from 'src/app/services/back.service';
import { NavigationService } from 'src/app/services/navigation.service';
import {
  ReaderFont,
  ReaderPreferences,
  ReaderPreferencesService,
  ReaderTheme,
} from 'src/app/services/reader-preferences.service';
import {
  ArticleInfo,
  type CitationPreview,
} from '../punto/punto/punto.component';
import { PuntoModule } from '../punto/punto.module';
import { CorpusService } from 'src/app/core/corpus/corpus.service';
import { UiI18nService } from 'src/app/core/i18n/ui-i18n.service';
import { barsAfterScroll } from 'src/app/core/shell/reader-bars.logic';
import {
  READER_GROW_BURST,
  READER_LOOKAHEAD_PX,
  READER_MAX_RENDERED,
  extendRenderedRange,
  holdUnitForExtend,
  routeFocusAction,
  scrollDeltaToHoldAnchor,
} from 'src/app/core/shell/reader-window.logic';
import { AnotacionesService } from 'src/app/services/anotaciones.service';
import { findUnitIndexForJump } from 'src/app/core/reading/reader-jump.logic';
import {
  exportOutcomeKey,
  formatAnotacionesExport,
  saveLocalText,
} from 'src/app/core/reading/anotaciones-export.logic';
import {
  formatReaderPosition,
  formatReaderRange,
  readerPlaceLabel,
  readingAnchorIndex,
  unitHasReadableBody,
} from 'src/app/core/reading/reader-position.logic';
import {
  adoptSpiedUnit,
  cite,
  documentIdKey,
  isReaderUrl,
  parseArrival,
  parseDocumentId,
  parseUnitIndex,
  sameCite,
  unitToReportAfterFill,
  unitToSave,
  type Cite,
  type UnitIndex,
} from 'src/app/core/reading/cite';
import { DvSheetComponent } from '../dv-sheet/dv-sheet.component';
import { DocTocComponent } from '../reading-cover/doc-toc.component';
import { RelatedUnitsPanelComponent } from '../related-units/related-units-panel.component';
import { PasajeComponent } from '../pasaje/pasaje.component';
import { WbarComponent } from '../wbar/wbar.component';
import {
  buildBibleTocFromCiteMap,
  buildDocumentToc,
  unitDisplayLabel,
  type TocEntry,
} from 'src/app/services/document-toc.logic';
import { biblePackIdForLocale } from 'src/app/core/liturgia/bible-cite.logic';
import { stampAllUnitsFromCiteMap } from 'src/app/core/liturgia/cite-map.logic';
import type { BibleCiteMap } from 'src/app/core/liturgia/cite-map.logic';
import {
  stepCitedContext,
  type CitedContextVerse,
} from 'src/app/core/reading/cited-passage-context.logic';
import {
  indexOfParagraphNumber,
  resolveCitedPassageFromCite,
  resolveCitedPassageFromLocalRef,
  type CitedPassage,
} from 'src/app/core/reading/resolve-cited-passage.logic';
import {
  citedPassageForPatristic,
  parsePatristicCite,
} from 'src/app/core/reading/patristic-cite.logic';
import type { Article } from 'src/app/core/corpus/corpus.models';
import {
  NarratorService,
  NarratorVoice,
  narrVoicePillLabel,
} from 'src/app/services/narrator.service';
import { NarratorPreferencesService } from 'src/app/services/narrator-preferences.service';
import { NarracionFgService } from 'src/app/services/narracion-fg.service';
import {
  nextSpeakableIndex,
  previousSpeakableIndex,
} from 'src/app/services/speech-prep.logic';
import { speechLangForDocumentLocale } from 'src/app/services/speech-lang.logic';
import { Capacitor } from '@capacitor/core';
import {
  READ_ALOUD_CHECKPOINT_KEY,
  afterUtterance,
  changeReadAloudRate,
  cycleDeviceVoice,
  deviceVoices,
  langPrefixOf,
  paragraphToFollowOnShow,
  parseReadAloudCheckpoint,
  planSpeak,
  utteranceRate,
  serializeReadAloudCheckpoint,
  toggleReadAloud,
  type ReadAloudPhase,
} from 'src/app/services/read-aloud.logic';
import { planTrackStep } from 'src/app/services/read-aloud-media.logic';
import {
  nextSleepMode,
  sleepDurationMs,
  sleepFireIsCurrent,
  sleepPauseAfterUtterance,
  sleepPillLabel,
  type ReadAloudSleepMode,
} from 'src/app/services/read-aloud-sleep.logic';
import {
  followAfterScroll,
  followAfterTransport,
  initialFollowScroll,
  sentenceHighlightAllowed,
  sentenceIndexAtChar,
  shouldAutoScroll,
  splitSpeechSentences,
  type FollowScrollState,
} from 'src/app/services/read-aloud-follow.logic';
import { pickSavedDeviceVoice } from 'src/app/services/narrator-device.logic';
import { coverNavCommandsForDocumentId } from 'src/app/core/santoral/santoral-units.logic';
import {
  clipSelectionExcerpt,
  keepSelectionPopoverOnCollapse,
  selectionPopoverPosition,
  shouldClearNativeSelectionMenu,
  type SelectionMenuEnv,
} from 'src/app/core/reading/selection-menu.logic';

const CONTEXT_SIZE = 5;
/** Show the hydration / prayer copy if the body is still loading. */
const SLOW_LOAD_MS = 800;

interface ThemeOption {
  value: ReaderTheme;
  label: string;
}

/** Hoja de lectura rápida: cita, origen y contexto vecino. */
interface QuickCite {
  label: string;
  status: 'loading' | 'ready' | 'missing';
  passage: CitedPassage | null;
  /** PG / PL. Closed until the reader opens “Edición”. */
  note: string | null;
  originTitle: string;
  originUnit: string;
  /** Array index of the paragraph that held the tapped citation. */
  originIndex: number | null;
  citedDocumentId: string | null;
  /** First cited unit. Abrir documento opens here. */
  openIndex: number | null;
  unitCount: number;
  edgeBefore: number;
  edgeAfter: number;
  before: CitedContextVerse[];
  after: CitedContextVerse[];
  canBefore: boolean;
  canAfter: boolean;
  contextBusy: boolean;
  contextNote: string | null;
}

/** Pantalla 2B/4A/4B · Lectura con selección de texto y notas locales. */
@Component({
  selector: 'app-lector',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    PuntoModule,
    DvSheetComponent,
    DocTocComponent,
    PasajeComponent,
    WbarComponent,
    RelatedUnitsPanelComponent,
  ],
  templateUrl: './lector.component.html',
  styleUrls: ['./lector.component.css'],
})
export class LectorComponent implements OnInit, OnDestroy {
  document: IndiceDocumentos | undefined = undefined;

  actual_articles: ArticleInfo[] = [];
  focusIndex = 0;
  quantity_to_load = 10;

  actual_inferior_limit = 0;
  actual_superior_limit = 0;

  loading = false;
  /** True after SLOW_LOAD_MS while still waiting on first body bytes. */
  slowLoad = false;
  load_error: string | null = null;

  prefsOpen = false;
  prefs: ReaderPreferences = this.readerPrefs.snapshot;

  /** Sheet del índice de navegación (wbar «Index» / «Índice»). */
  indexOpen = false;
  chapters: TocEntry[] = [];
  private indexLoadSub: Subscription | null = null;

  jumpOpen = false;
  jumpQuery = '';
  jumpError = '';
  studyOpen = false;
  exportMsg = '';

  /** Índice global (index_array) de la unidad visible — alimenta rfoot. */
  visibleIndex = 0;
  /** Cierre de vocabulario del párrafo visible. Cerrado al entrar; no es historial. */
  vocabOpen = false;

  /** 4A: popover de selección. */
  selPop: { top: number; left: number } | null = null;
  selExcerpt = '';
  selUnitIndex: number | null = null;
  selFeedback: string | null = null;
  /**
   * True after clearing the native Selection so Chrome's ActionMode dismisses
   * while the app popover keeps the excerpt.
   */
  private selHold = false;

  /** 4B: sheet de nueva nota. */
  notaOpen = false;
  notaText = '';

  /**
   * Shared cited-passage sheet (bible or doc-to-doc).
   * Back closes it before climbing the reader hierarchy.
   */
  quickCite: QuickCite | null = null;
  private citeLoadSub: Subscription | null = null;
  /** Drops a context load that outlives the sheet. */
  private contextGen = 0;
  @ViewChild('quickOriginal') quickOriginal?: ElementRef<HTMLElement>;

  /** F4: barras auto-ocultables al desplazar. */
  barsHidden = false;
  private lastScrollY = 0;
  private scrollAccum = 0;
  /** True while a route jump scrolls. That jump is not the reader moving down. */
  private jumpGuardsBars = false;
  private jumpGuardTimer: ReturnType<typeof setTimeout> | null = null;

  /** 5D · Narrador (TTS del dispositivo). `narrPlaying` alimenta la pastilla. */
  narrPlaying = false;
  narrRate = 1;
  narrIndex = 0;
  /** idle: play desde el párrafo visible. paused: retomar `narrIndex`. */
  narrPhase: ReadAloudPhase = 'idle';
  narrSleepMode: ReadAloudSleepMode = 'off';
  private sleepTimer: ReturnType<typeof setTimeout> | null = null;
  private sleepTimerId = 0;
  private followScroll: FollowScrollState = initialFollowScroll();
  private narrProgrammaticScroll = false;
  private narrProgrammaticTimer: ReturnType<typeof setTimeout> | null = null;
  private narrHighlightTimer: ReturnType<typeof setInterval> | null = null;

  /** Voces del TTS del dispositivo para el idioma del documento. */
  narrVoices: NarratorVoice[] = [];
  narrVoice: NarratorVoice | null = null;
  /** Promise of the latest voice load (autoNarr / play wait on this). */
  private narrVoicesLoad: Promise<void> | null = null;
  private narrVoicePrefix = '';
  private narrVoiceGen = 0;
  /** Invalida un arranque que aún espera el catálogo de voces. */
  private narrStartGen = 0;
  /** Documento cuyo checkpoint ya se aplicó en esta instancia. */
  private checkpointAppliedFor: string | null = null;

  /** Orden del diseño 3F + Mono (monocromo oscuro, default). */
  readonly themeOptions: ThemeOption[] = [
    { value: 'claro', label: 'Claro' },
    { value: 'sepia', label: 'Sepia' },
    { value: 'oscuro', label: 'Oscuro' },
    { value: 'amoled', label: 'AMOLED' },
    { value: 'mono', label: 'Mono' },
    { value: 'system', label: 'Sistema' },
  ];

  private sub = new Subscription();
  private loadSub: Subscription | null = null;
  /** Generation captured when this window was painted. */
  private paintGeneration = 0;
  private unregisterBack: (() => void) | null = null;
  private io?: IntersectionObserver;
  private scrollPending = false;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  /** Unit the route asked for, until that unit leaves the viewport. */
  private pinnedUnit: UnitIndex | null = null;
  /** Unit last written by the scroll spy. Its route echo must not re-scroll. */
  private reportedUnit: number | null = null;
  private sentinelEl?: HTMLElement;
  private pendingAnchor: { unit: number; top: number } | null = null;
  private pendingGrow = false;
  private settleGen = 0;
  private settleWaits = 0;
  private growBurst = 0;
  /** False until scrollIntoView has run for `pinnedUnit`. */
  private pinScrolled = false;
  /** True once a navigation has left the reader, or this view is tearing down. */
  private closing = false;
  private slowLoadTimer: ReturnType<typeof setTimeout> | null = null;
  private selDebounce: ReturnType<typeof setTimeout> | null = null;
  private feedbackTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly onScroll = (): void => {
    if (this.scrollPending) return;
    this.scrollPending = true;
    requestAnimationFrame(() => {
      this.scrollPending = false;
      if (this.selPop || this.selHold) {
        this.selHold = false;
        this.selPop = null;
      }
      if (!this.jumpGuardsBars) this.growBurst = 0;
      this.updateBarsVisibility();
      this.updateVisibleUnit();
      this.noteNarrManualScroll();
    });
  };

  private readonly onContextMenu = (e: Event): void => {
    if (this.selPop || this.selHold) {
      e.preventDefault();
      return;
    }
    const t = e.target as Node | null;
    if (!t || !this.host.nativeElement.contains(t)) return;
    if (shouldClearNativeSelectionMenu(this.selectionMenuEnv())) {
      e.preventDefault();
    }
  };

  /** After clearing the native Selection, a tap outside the popover closes it. */
  private readonly onPointerDownCapture = (e: PointerEvent): void => {
    if (!this.selPop || !this.selHold) return;
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    const inPop = path.some(
      (n) => n instanceof Element && n.classList.contains('selpop'),
    );
    if (inPop) return;
    this.dismissSelection();
  };

  private selectionMenuEnv(): SelectionMenuEnv {
    const mm = (q: string): boolean => {
      try {
        return !!window.matchMedia?.(q).matches;
      } catch {
        return false;
      }
    };
    let isNativePlatform = false;
    try {
      isNativePlatform = Capacitor.isNativePlatform();
    } catch {
      isNativePlatform = false;
    }
    return {
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
      pointerCoarse: typeof window !== 'undefined' && mm('(pointer: coarse)'),
      hoverNone: typeof window !== 'undefined' && mm('(hover: none)'),
      isNativePlatform,
    };
  }

  /** F4: oculta las barras al bajar >24px, las muestra al subir.
   *  Siempre visibles en los extremos, con ajustes/narrador abiertos,
   *  y mientras un salto de ruta está en curso. */
  private updateBarsVisibility(): void {
    if (typeof window === 'undefined') return;
    const y = window.scrollY;
    const doc = document.documentElement;
    const next = barsAfterScroll(
      {
        lastScrollY: this.lastScrollY,
        scrollAccum: this.scrollAccum,
        barsHidden: this.barsHidden,
      },
      {
        y,
        atTop: y < 48,
        atBottom: y + window.innerHeight >= doc.scrollHeight - 48,
        uiOpen:
          this.prefsOpen ||
          this.indexOpen ||
          this.notaOpen ||
          this.jumpOpen ||
          this.studyOpen ||
          !!this.quickCite ||
          this.narrPlaying,
        jumpGuardsBars: this.jumpGuardsBars,
      },
    );
    this.lastScrollY = next.lastScrollY;
    this.scrollAccum = next.scrollAccum;
    this.barsHidden = next.barsHidden;
  }

  /** Keep bars up across the scroll events that scrollIntoView emits. */
  private armJumpGuard(): void {
    this.jumpGuardsBars = true;
    if (this.jumpGuardTimer) clearTimeout(this.jumpGuardTimer);
    this.jumpGuardTimer = setTimeout(() => {
      this.jumpGuardTimer = null;
      this.jumpGuardsBars = false;
      this.scrollAccum = 0;
      this.barsHidden = false;
      if (typeof window !== 'undefined') this.lastScrollY = window.scrollY;
    }, 120);
  }

  private readonly onSelectionChange = (): void => {
    if (this.selDebounce) clearTimeout(this.selDebounce);
    this.selDebounce = setTimeout(() => {
      this.selDebounce = null;
      this.evaluateSelection();
    }, 220);
  };

  @ViewChild('sentinel')
  set sentinelRef(el: ElementRef<HTMLElement> | undefined) {
    this.sentinelEl = el?.nativeElement;
    this.attachObserver(this.sentinelEl);
  }

  /** Tick so chrome labels re-resolve when UI locale changes. */
  localeTick = 0;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    public navigationService: NavigationService,
    private readerPrefs: ReaderPreferencesService,
    private corpus: CorpusService,
    private anotaciones: AnotacionesService,
    private back: BackService,
    private narrator: NarratorService,
    private narrPrefs: NarratorPreferencesService,
    private narracionFg: NarracionFgService,
    private zone: NgZone,
    private host: ElementRef<HTMLElement>,
    public i18n: UiI18nService,
  ) {
    this.sub.add(
      combineLatest([this.route.paramMap, this.route.url]).subscribe(() => {
        this.load_data();
      })
    );
    this.sub.add(
      this.i18n.locale$.subscribe(() => {
        this.localeTick++;
      }),
    );
  }

  t(key: string, params?: Record<string, string | number>): string {
    void this.localeTick;
    return this.i18n.t(key, params);
  }

  ngOnInit(): void {
    // 7A: el back cierra el popover de selección antes de navegar.
    this.unregisterBack = this.back.register(() => {
      if (this.selPop || this.selHold) {
        this.dismissSelection();
        return true;
      }
      if (this.vocabOpen) {
        this.vocabOpen = false;
        return true;
      }
      return false;
    });
    this.readerPrefs.applyToDom();
    this.sub.add(
      this.readerPrefs.prefs$.subscribe((p) => {
        this.prefs = p;
      })
    );
    this.sub.add(
      this.router.events.subscribe((ev) => {
        if (ev instanceof NavigationStart) {
          if (!isReaderUrl(ev.url)) this.closing = true;
          return;
        }
        if (ev instanceof NavigationCancel || ev instanceof NavigationError) {
          this.closing = false;
        }
      }),
    );
    if (typeof window !== 'undefined') {
      window.addEventListener('scroll', this.onScroll, { passive: true });
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('selectionchange', this.onSelectionChange);
      document.addEventListener('visibilitychange', this.onVisibility);
      document.addEventListener('contextmenu', this.onContextMenu);
      document.addEventListener('pointerdown', this.onPointerDownCapture, true);
    }
    this.narrRate = this.narrPrefs.rate;
    if (this.narrSupported) {
      void this.loadNarrVoices();
    }
    this.narrator.bindReadAloudSession({
      onPlay: () => this.zone.run(() => this.playNarratorFromMedia()),
      onPause: () => this.zone.run(() => this.pauseNarrator()),
      onPrevious: () => this.zone.run(() => this.stepNarrator('previous')),
      onNext: () => this.zone.run(() => this.stepNarrator('next')),
    });
  }

  ngOnDestroy(): void {
    this.closing = true;
    this.settleGen++;
    this.unregisterBack?.();
    this.unregisterBack = null;
    this.stopNarrator();
    this.clearSleepTimer();
    this.stopNarrHighlight();
    this.narrator.releaseReadAloudSession();
    this.loadSub?.unsubscribe();
    this.loadSub = null;
    this.contextGen += 1;
    this.citeLoadSub?.unsubscribe();
    this.citeLoadSub = null;
    this.indexLoadSub?.unsubscribe();
    this.indexLoadSub = null;
    this.sub.unsubscribe();
    this.io?.disconnect();
    if (typeof window !== 'undefined') {
      window.removeEventListener('scroll', this.onScroll);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('selectionchange', this.onSelectionChange);
      document.removeEventListener('visibilitychange', this.onVisibility);
      document.removeEventListener('contextmenu', this.onContextMenu);
      document.removeEventListener(
        'pointerdown',
        this.onPointerDownCapture,
        true,
      );
    }
    if (this.selDebounce) clearTimeout(this.selDebounce);
    if (this.feedbackTimer) clearTimeout(this.feedbackTimer);
    if (this.jumpGuardTimer) {
      clearTimeout(this.jumpGuardTimer);
      this.jumpGuardTimer = null;
    }
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    this.persistProgress(this.visibleIndex);
    if (this.slowLoadTimer) {
      clearTimeout(this.slowLoadTimer);
      this.slowLoadTimer = null;
    }
  }

  /**
   * Citation click: load the target pack and show only the cited units
   * through the shared resolver. Route and cite stack stay put.
   */
  onCitationPreview(event: CitationPreview, source?: ArticleInfo): void {
    const local = event.seg.local;
    const patristic = event.seg.patristic
      ? parsePatristicCite(event.seg.label || '')
      : null;
    const ecclesial = event.seg.ecclesial;
    const bible =
      event.seg.bible === true && !local && !patristic && !ecclesial;
    if (!local && !patristic && !bible && !ecclesial) return;
    const docId = patristic
      ? parseDocumentId(patristic.documentId)
      : ecclesial
        ? parseDocumentId(ecclesial.documentId)
        : bible
          ? parseDocumentId(
              biblePackIdForLocale(this.readerPrefs.resolveContentLocale()),
            )
          : parseDocumentId(local?.idDocumento);
    const anchor = local ? parseUnitIndex(local.idPunto) : 0;
    if (!docId || (!patristic && !bible && !ecclesial && anchor == null)) return;
    const documentId = documentIdKey(docId);
    const label = event.seg.label?.trim() || documentId;
    const note = patristic?.editionNote ?? null;
    const origin = this.quickCiteOrigin(source);
    this.contextGen += 1;
    this.citeLoadSub?.unsubscribe();
    this.quickCite = this.emptyQuickCite(label, 'loading', null, note, origin);
    const load$ = patristic
      ? this.corpus.ensureLoaded(documentId)
      : this.corpus.ensureForCitedPassage(documentId, {
          citeLabel: label,
          ...(bible ? {} : { anchorIndex: ecclesial ? 0 : anchor ?? 0 }),
        });
    this.citeLoadSub = load$.subscribe({
      next: (doc) => {
        if (!this.quickCite || this.quickCite.label !== label) return;
        const units = (doc.documento || []) as Article[];
        const citedAnchor = ecclesial
          ? indexOfParagraphNumber(units, ecclesial.paragraph)
          : anchor ?? 0;
        if (ecclesial && citedAnchor == null) {
          this.quickCite = this.emptyQuickCite(
            label,
            'missing',
            null,
            note,
            origin,
          );
          return;
        }
        const passage = patristic
          ? citedPassageForPatristic(patristic, units)
          : bible
            ? resolveCitedPassageFromCite(documentId, label, units)
            : resolveCitedPassageFromLocalRef(
                documentId,
                citedAnchor ?? 0,
                label,
                units,
              );
        const unitCount = Math.max(
          units.length,
          doc.meta?.unitCount ?? 0,
        );
        this.quickCite = this.emptyQuickCite(
          label,
          passage?.verses.length ? 'ready' : 'missing',
          passage,
          note,
          origin,
          documentId,
          unitCount,
        );
      },
      error: () => {
        if (!this.quickCite || this.quickCite.label !== label) return;
        this.quickCite = this.emptyQuickCite(label, 'missing', null, note, origin);
      },
    });
  }

  closeQuickCite(): void {
    this.contextGen += 1;
    this.citeLoadSub?.unsubscribe();
    this.citeLoadSub = null;
    this.quickCite = null;
  }

  /** One neighboring verse or paragraph, inside the sheet. */
  expandQuickCite(direction: 'before' | 'after'): void {
    const start = this.quickCite;
    if (
      !start ||
      start.status !== 'ready' ||
      start.contextBusy ||
      !start.citedDocumentId
    ) {
      return;
    }
    if (direction === 'before' && !start.canBefore) return;
    if (direction === 'after' && !start.canAfter) return;
    const gen = ++this.contextGen;
    const label = start.label;
    const documentId = start.citedDocumentId;
    this.quickCite = { ...start, contextBusy: true, contextNote: null };
    void this.fillQuickCiteContext(gen, label, documentId, direction);
  }

  /** Cited work at the first cited unit. The source stays on the stack. */
  openCitedDocument(): void {
    const cite = this.quickCite;
    if (!cite?.citedDocumentId || cite.openIndex == null) return;
    const documentId = cite.citedDocumentId;
    const unitIndex = cite.openIndex;
    this.closeQuickCite();
    this.navigationService.openReading(documentId, {
      unitIndex,
      stack: 'push',
    });
  }

  private quickCiteOrigin(source?: ArticleInfo): {
    originTitle: string;
    originUnit: string;
    originIndex: number | null;
  } {
    const originTitle = this.meta?.title || this.documentTitle;
    const originUnit = source
      ? this.unidadLabelDe(source)
      : this.unidadLabelAt(this.visibleIndex);
    const stamped = source?.article?.index_array;
    const originIndex =
      typeof stamped === 'number'
        ? stamped
        : source
          ? null
          : this.visibleIndex;
    return { originTitle, originUnit, originIndex };
  }

  private emptyQuickCite(
    label: string,
    status: QuickCite['status'],
    passage: CitedPassage | null,
    note: string | null,
    origin: {
      originTitle: string;
      originUnit: string;
      originIndex: number | null;
    },
    citedDocumentId: string | null = null,
    unitCount = 0,
  ): QuickCite {
    const indexes = (passage?.verses ?? [])
      .map((verse) => verse.index)
      .filter((index) => Number.isInteger(index) && index >= 0);
    const edgeBefore = indexes.length ? Math.min(...indexes) : 0;
    const edgeAfter = indexes.length ? Math.max(...indexes) : -1;
    const openIndex = passage?.verses.length ? passage.verses[0].index : null;
    return {
      label,
      status,
      passage,
      note,
      ...origin,
      citedDocumentId: passage ? citedDocumentId : null,
      openIndex,
      unitCount,
      edgeBefore,
      edgeAfter,
      before: [],
      after: [],
      canBefore: indexes.length > 0 && edgeBefore > 0,
      canAfter: indexes.length > 0 && unitCount > 0 && edgeAfter + 1 < unitCount,
      contextBusy: false,
      contextNote: null,
    };
  }

  private async fillQuickCiteContext(
    gen: number,
    label: string,
    documentId: string,
    direction: 'before' | 'after',
  ): Promise<void> {
    let units: Article[] | null = null;
    for (let stepNo = 0; stepNo < 12; stepNo++) {
      if (!this.sameQuickCite(gen, label)) return;
      const cite = this.quickCite;
      if (!cite) return;
      const edge = direction === 'before' ? cite.edgeBefore : cite.edgeAfter;
      let step = stepCitedContext(units, edge, direction, cite.unitCount);
      if (step.kind === 'load') {
        try {
          const doc = await firstValueFrom(
            this.corpus.ensureUnits(documentId, step.index, step.index + 1),
          );
          if (!this.sameQuickCite(gen, label)) return;
          units = (doc.documento || []) as Article[];
          const unitCount = Math.max(
            cite.unitCount,
            units.length,
            doc.meta?.unitCount ?? 0,
          );
          if (unitCount !== cite.unitCount && this.quickCite) {
            this.quickCite = { ...this.quickCite, unitCount };
          }
          step = stepCitedContext(
            units,
            edge,
            direction,
            this.quickCite?.unitCount ?? unitCount,
          );
          if (step.kind === 'load') step = { kind: 'skip', edge: step.index };
        } catch {
          this.noteQuickCiteContext(
            gen,
            label,
            'No se pudo leer el contexto en este dispositivo.',
          );
          return;
        }
      }
      if (!this.sameQuickCite(gen, label) || !this.quickCite) return;
      if (step.kind === 'end') {
        const grew =
          direction === 'before'
            ? this.quickCite.before.length > 0
            : this.quickCite.after.length > 0;
        this.quickCite = {
          ...this.quickCite,
          contextBusy: false,
          canBefore:
            direction === 'before' ? false : this.quickCite.canBefore,
          canAfter: direction === 'after' ? false : this.quickCite.canAfter,
          contextNote: grew
            ? null
            : 'No hay más texto en el corpus de este dispositivo.',
        };
        return;
      }
      if (step.kind === 'skip') {
        this.moveQuickCiteEdge(direction, step.edge);
        continue;
      }
      this.pushQuickCiteVerse(direction, step.verse, step.edge);
      this.keepCitedOriginalInView();
      return;
    }
    this.noteQuickCiteContext(
      gen,
      label,
      'No hay más texto en el corpus de este dispositivo.',
    );
  }

  private sameQuickCite(gen: number, label: string): boolean {
    return (
      this.contextGen === gen &&
      !!this.quickCite &&
      this.quickCite.label === label
    );
  }

  private moveQuickCiteEdge(
    direction: 'before' | 'after',
    edge: number,
  ): void {
    const cite = this.quickCite;
    if (!cite) return;
    const edgeBefore = direction === 'before' ? edge : cite.edgeBefore;
    const edgeAfter = direction === 'after' ? edge : cite.edgeAfter;
    this.quickCite = {
      ...cite,
      edgeBefore,
      edgeAfter,
      canBefore: edgeBefore > 0,
      canAfter: cite.unitCount > 0 && edgeAfter + 1 < cite.unitCount,
    };
  }

  private pushQuickCiteVerse(
    direction: 'before' | 'after',
    verse: CitedContextVerse,
    edge: number,
  ): void {
    const cite = this.quickCite;
    if (!cite) return;
    const edgeBefore = direction === 'before' ? edge : cite.edgeBefore;
    const edgeAfter = direction === 'after' ? edge : cite.edgeAfter;
    this.quickCite = {
      ...cite,
      before: direction === 'before' ? [verse, ...cite.before] : cite.before,
      after: direction === 'after' ? [...cite.after, verse] : cite.after,
      edgeBefore,
      edgeAfter,
      canBefore: edgeBefore > 0,
      canAfter: cite.unitCount > 0 && edgeAfter + 1 < cite.unitCount,
      contextBusy: false,
      contextNote: null,
    };
  }

  private noteQuickCiteContext(gen: number, label: string, note: string): void {
    if (!this.sameQuickCite(gen, label) || !this.quickCite) return;
    this.quickCite = {
      ...this.quickCite,
      contextBusy: false,
      contextNote: note,
    };
  }

  private keepCitedOriginalInView(): void {
    const el = this.quickOriginal?.nativeElement;
    if (!el || typeof el.scrollIntoView !== 'function') return;
    setTimeout(() => {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }, 0);
  }

  get narrSupported(): boolean {
    return this.narrator.supported;
  }

  /** Mobile position bar — same *ngIf as `.rfoot`. */
  get showReaderFoot(): boolean {
    return !this.loading && !!this.document;
  }

  /** Narrator chrome — same *ngIf as `.narr`. */
  get showReaderNarr(): boolean {
    return !this.loading && !!this.document && this.narrSupported;
  }

  get narrLabel(): string {
    const total = this.document?.documento.length ?? 0;
    if (!total) return 'Narrador';
    return formatReaderPosition(this.document?.documento, this.narrIndex, total);
  }

  get narrProgressPct(): number {
    const total = this.document?.documento.length ?? 0;
    if (!total) return 0;
    return Math.min(100, Math.round(((this.narrIndex + 1) / total) * 100));
  }

  toggleNarrator(): void {
    if (!this.narrSupported) {
      this.flashFeedback('Narración no disponible en este navegador');
      return;
    }
    const decision = toggleReadAloud({
      phase: this.narrPhase,
      unitIndex: this.narrIndex,
      visibleIndex: this.visibleIndex,
    });
    if (decision.action === 'pause') {
      this.pauseNarrator();
      return;
    }
    this.narrator.holdWebMedia();
    this.narrPhase = 'playing';
    this.followScroll = followAfterTransport();
    this.armSleepTimer();
    this.narrator.syncReadAloudMedia({
      title: this.documentTitle,
      phase: 'playing',
    });
    void this.startNarratorFrom(decision.fromIndex);
  }

  /**
   * Párrafo anterior o siguiente. El mismo corte que las teclas del sistema.
   * Si hay narración, sigue; si estaba en pausa o en idle, arranca.
   */
  stepNarrator(direction: 'previous' | 'next'): void {
    const doc = this.document?.documento;
    if (!this.narrSupported || !doc?.length) return;
    const base = this.narrPhase === 'idle' ? this.visibleIndex : this.narrIndex;
    const step = planTrackStep({
      direction,
      unitIndex: base,
      unitCount: doc.length,
    });
    if (!step) return;
    const speakOpts = this.speechPrepOpts();
    const hit =
      direction === 'next'
        ? nextSpeakableIndex(doc as unknown[], step.fromIndex, speakOpts)
        : previousSpeakableIndex(doc as unknown[], step.fromIndex, speakOpts);
    if (!hit) return;
    this.narrator.holdWebMedia();
    this.narrPhase = 'playing';
    this.followScroll = followAfterTransport();
    this.armSleepTimer();
    this.narrator.syncReadAloudMedia({
      title: this.documentTitle,
      phase: 'playing',
    });
    this.narrPlaying = false;
    void this.narrator.cancel();
    void this.startNarratorFrom(hit.index);
  }

  canStepNarrator(direction: 'previous' | 'next'): boolean {
    const total = this.document?.documento.length ?? 0;
    const index = this.narrPhase === 'idle' ? this.visibleIndex : this.narrIndex;
    return (
      planTrackStep({ direction, unitIndex: index, unitCount: total }) != null
    );
  }

  /** Play de la sesión de medios. No pausa si ya está sonando. */
  private playNarratorFromMedia(): void {
    if (!this.narrSupported || !this.document) return;
    if (this.narrPhase === 'playing') {
      this.narrator.holdWebMedia();
      this.narrator.syncReadAloudMedia({
        title: this.documentTitle,
        phase: 'playing',
      });
      return;
    }
    const decision = toggleReadAloud({
      phase: this.narrPhase,
      unitIndex: this.narrIndex,
      visibleIndex: this.visibleIndex,
    });
    if (decision.action !== 'speak') return;
    this.narrator.holdWebMedia();
    this.narrPhase = 'playing';
    this.followScroll = followAfterTransport();
    this.armSleepTimer();
    this.narrator.syncReadAloudMedia({
      title: this.documentTitle,
      phase: 'playing',
    });
    void this.startNarratorFrom(decision.fromIndex);
  }

  cycleSleep(): void {
    this.narrSleepMode = nextSleepMode(this.narrSleepMode);
    if (this.narrPhase === 'playing') this.armSleepTimer();
    else this.clearSleepTimer();
  }

  get narrSleepLabel(): string {
    return sleepPillLabel(this.narrSleepMode, this.t('reader.sleep'));
  }

  get narrSleepTitle(): string {
    if (this.narrSleepMode === 'off') return this.t('reader.sleep');
    if (this.narrSleepMode === 'paragraph') return this.t('reader.sleep_aria');
    return `${this.narrSleepMode} min`;
  }

  get narrHighlightOn(): boolean {
    return this.narrPhase === 'playing' || this.narrPhase === 'paused';
  }

  cycleRate(): void {
    const next = changeReadAloudRate({
      phase: this.narrPhase,
      rate: this.narrRate,
      unitIndex: this.narrIndex,
    });
    this.narrRate = next.rate;
    this.narrPrefs.setRate(next.rate);
    // El párrafo sigue. La voz nueva arranca en la palabra actual.
    if (next.restartFrom == null) return;
    void this.narrator.retune({ rate: this.narrUtteranceRate() });
  }

  /** Voces del TTS del dispositivo para el idioma del documento. */
  private loadNarrVoices(): Promise<void> {
    this.narrVoicesLoad = this.loadNarrVoicesInner();
    return this.narrVoicesLoad;
  }

  private async loadNarrVoicesInner(): Promise<void> {
    const prefix = this.speechLangPrefix();
    const gen = ++this.narrVoiceGen;
    const all = await this.narrator.listVoices(prefix);
    if (gen !== this.narrVoiceGen) return;
    this.narrVoicePrefix = prefix;
    this.narrVoices = deviceVoices(all, prefix);
    this.applyGlobalVoice();
  }

  /** Voz de dispositivo de este idioma. No pisa `voiceId` si falta o es Grok. */
  private applyGlobalVoice(): void {
    this.narrVoice = pickSavedDeviceVoice(
      this.narrVoices,
      {
        voiceId: this.narrPrefs.voiceId,
        voiceByLang: this.narrPrefs.snapshot.voiceByLang,
      },
      this.speechLangPrefix(),
    );
  }

  /** Siguiente voz del dispositivo. Si narra, sigue en la palabra actual. */
  cycleVoice(): void {
    const next = cycleDeviceVoice(this.narrVoices, this.narrVoice?.id ?? null);
    if (!next) return;
    this.narrVoice = next;
    this.narrPrefs.rememberDeviceVoice(this.speechLangPrefix(), this.narrVoice.id);
    this.flashFeedback(`Voz: ${this.narrVoiceName}`);
    if (this.narrPhase !== 'playing') return;
    void this.narrator.retune({
      voice: this.narrVoice,
      lang: this.narrVoice.lang || this.speechLang(),
    });
  }

  /** Ritmo de la unidad en curso, con la escala de los títulos. */
  private narrUtteranceRate(): number {
    const doc = this.document?.documento;
    const hit =
      doc && this.narrIndex >= 0
        ? nextSpeakableIndex(doc as unknown[], this.narrIndex, this.speechPrepOpts())
        : null;
    return utteranceRate(this.narrRate, hit?.prep.kind, hit?.prep.rateScale);
  }

  get narrVoiceName(): string {
    return this.narrVoice?.name ?? 'Voz del sistema';
  }

  /** Etiqueta corta para la pastilla: Grok · id o lang del sistema. */
  get narrVoiceLabel(): string {
    return narrVoicePillLabel(this.narrVoice, this.narrVoices);
  }

  /** Al encender la pantalla, el párrafo narrado vuelve a la vista. */
  private readonly onVisibility = (): void => {
    const hidden = this.screenOff();
    const index = paragraphToFollowOnShow({
      phase: this.narrPhase,
      unitIndex: this.narrIndex,
      hidden,
    });
    if (index != null) this.ensureNarrVisible(index);
    if (hidden || this.narrPhase !== 'playing') return;
    if (this.narrator.recoverWebSpeech() !== 'dropped') return;
    this.narrStartGen++;
    this.narrPlaying = false;
    void this.narrator.cancel();
    void this.startNarratorFrom(this.narrIndex);
  };

  private startNarrator(): void {
    void this.startNarratorFrom(this.visibleIndex);
  }

  /**
   * Arranca (o reanuda) narración resolviendo siempre la voz global
   * guardada. Espera a listVoices si aún no hay catálogo (race autoNarr).
   */
  private async startNarratorFrom(index: number): Promise<void> {
    if (!this.narrSupported || !this.document) return;
    const generation = ++this.narrStartGen;
    this.narrPhase = 'playing';
    const prefix = this.speechLangPrefix();
    if (!this.narrVoices.length || this.narrVoicePrefix !== prefix) {
      await this.loadNarrVoices();
    } else {
      this.applyGlobalVoice();
    }
    if (generation !== this.narrStartGen || this.narrPhase !== 'playing') return;
    this.narrIndex = index;
    this.followScroll = followAfterTransport();
    this.armSleepTimer();
    this.speakFrom(this.narrIndex);
  }

  private speakFrom(index: number): void {
    const doc = this.document?.documento;
    const screenOff = this.screenOff();
    const hit =
      doc && index >= 0
        ? nextSpeakableIndex(doc as unknown[], index, this.speechPrepOpts())
        : null;
    const step = planSpeak({
      speakableIndex: hit?.index ?? null,
      userRate: this.narrRate,
      kind: hit?.prep.kind,
      rateScale: hit?.prep.rateScale,
      screenOff,
      platform: this.narrPlatform(),
    });
    if (!doc || step.action === 'stop') {
      this.narrPhase = 'idle';
      this.narrPlaying = false;
      this.clearSleepTimer();
      this.stopNarrHighlight();
      if (doc) this.clearReadAloudCheckpoint();
      void this.narracionFg.stop();
      this.narrator.syncReadAloudMedia({
        title: this.documentTitle,
        phase: 'idle',
      });
      return;
    }
    const { index: speakIndex, prep } = hit!;
    // Prefijo de cita según preferencia (goal)
    let speakText = prep.text;
    if (this.narrPrefs.snapshot.readCitationPrefix) {
      const unit = this.document?.documento?.[speakIndex];
      const refs = unit?.referencias;
      if (Array.isArray(refs) && refs.length > 0) {
        const labels = refs
          .map((r) => r.descripcion)
          .filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
          .join(', ');
        if (labels) {
          speakText = `Cita ${labels}. Dice: ${prep.text}`;
        }
      }
    }
    // Re-resolve device voice each utterance (prefs may change; catalog may grow).
    this.applyGlobalVoice();
    this.narrPhase = 'playing';
    this.narrPlaying = true;
    this.narrIndex = step.index;
    this.rememberReadAloudCheckpoint('playing', step.index);
    if (step.foreground) {
      void this.narracionFg.start(this.documentTitle);
    } else {
      void this.narracionFg.stop();
    }
    if (
      shouldAutoScroll({
        follow: this.followScroll.follow,
        planFollow: step.follow,
        screenOff,
      })
    ) {
      this.ensureNarrVisible(step.index);
    }
    this.startNarrHighlight();
    if (screenOff) this.persistProgress(step.index);
    this.narrator.syncReadAloudMedia({
      title: this.documentTitle,
      phase: 'playing',
    });
    // La promesa de speak() se resuelve fuera de la zona de Angular, así
    // encadenar párrafos con la pantalla apagada no dispara change detection.
    // Con la app visible se re-entra en la zona para refrescar la pastilla.
    const lang = this.speechLang();
    const voice = this.narrVoice;
    const generation = this.narrStartGen;
    this.zone.runOutsideAngular(() => {
      void this.narrator
        .speak(speakText, {
          lang,
          rate: step.rate,
          voice,
        })
        .then((finished) => {
          if (generation !== this.narrStartGen) return;
          const next = afterUtterance({
            phase: this.narrPhase,
            unitIndex: speakIndex,
            finished,
            screenOff: this.screenOff(),
          });
          if (!next.advance) return;
          if (
            sleepPauseAfterUtterance({
              mode: this.narrSleepMode,
              finished,
              phase: this.narrPhase,
            })
          ) {
            this.zone.run(() => this.pauseNarrator());
            return;
          }
          const go = () => {
            this.narrIndex = next.unitIndex;
            if (next.persist) this.persistProgress(next.unitIndex);
            this.speakFrom(next.unitIndex);
          };
          if (next.follow) this.zone.run(go);
          else go();
        });
    });
  }

  /**
   * Garantiza que el numeral narrado esté renderizado (extendiendo la
   * ventana de artículos si hace falta) y lo desplaza al centro del viewport.
   */
  private ensureNarrVisible(index: number): void {
    const total = this.document?.documento.length ?? 0;
    let guard = 0;
    while (
      index >= this.actual_superior_limit &&
      this.actual_superior_limit < total &&
      guard++ < total
    ) {
      const before = this.actual_superior_limit;
      this.load_next();
      if (this.actual_superior_limit <= before) break;
    }
    guard = 0;
    while (
      index < this.actual_inferior_limit &&
      this.actual_inferior_limit > 0 &&
      guard++ < total
    ) {
      const before = this.actual_inferior_limit;
      this.load_before();
      if (this.actual_inferior_limit >= before) break;
    }
    setTimeout(() => {
      const el = document.querySelector(`app-punto[data-idx="${index}"]`);
      if (!el) return;
      this.markNarrProgrammaticScroll();
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
  }

  private pauseNarrator(): void {
    this.narrStartGen++;
    this.narrPhase = 'paused';
    this.narrPlaying = false;
    this.clearSleepTimer();
    this.stopNarrHighlight();
    this.rememberReadAloudCheckpoint('paused', this.narrIndex);
    void this.narrator.cancel();
    void this.narracionFg.stop();
    this.narrator.syncReadAloudMedia({
      title: this.documentTitle,
      phase: 'paused',
    });
  }

  /** Corta el audio. Si estaba sonando, el checkpoint queda en pausa para retomar. */
  private stopNarrator(): void {
    this.narrStartGen++;
    this.clearSleepTimer();
    this.stopNarrHighlight();
    if (this.narrPhase === 'playing') {
      this.narrPhase = 'paused';
      this.narrPlaying = false;
      this.rememberReadAloudCheckpoint('paused', this.narrIndex);
    }
    void this.narrator.cancel();
    void this.narracionFg.stop();
    if (this.narrPhase === 'paused') {
      this.narrator.syncReadAloudMedia({
        title: this.documentTitle,
        phase: 'paused',
      });
    }
  }

  private screenOff(): boolean {
    return typeof document !== 'undefined' && document.hidden;
  }

  private narrPlatform(): string {
    try {
      return Capacitor.getPlatform();
    } catch {
      return 'web';
    }
  }

  private speechLangPrefix(): string {
    return langPrefixOf(this.speechLang());
  }

  private rememberReadAloudCheckpoint(
    phase: 'playing' | 'paused',
    unitIndex: number,
  ): void {
    const documentId = this.document?.id;
    if (!documentId) return;
    this.writeReadAloudCheckpoint(
      serializeReadAloudCheckpoint({ documentId, unitIndex, phase }),
    );
  }

  private clearReadAloudCheckpoint(): void {
    this.writeReadAloudCheckpoint(null);
  }

  private readReadAloudCheckpoint(): string | null {
    try {
      return localStorage.getItem(READ_ALOUD_CHECKPOINT_KEY);
    } catch {
      return null;
    }
  }

  private writeReadAloudCheckpoint(raw: string | null): void {
    try {
      if (raw == null) localStorage.removeItem(READ_ALOUD_CHECKPOINT_KEY);
      else localStorage.setItem(READ_ALOUD_CHECKPOINT_KEY, raw);
    } catch {
      /* storage no disponible */
    }
  }

  /**
   * Al abrir el documento, el play retoma el párrafo guardado.
   * No arranca solo: la pastilla sigue en pausa hasta que la persona pulsa.
   */
  private restoreReadAloudIfNeeded(): void {
    const documentId = this.document?.id;
    if (!documentId || this.checkpointAppliedFor === documentId) return;
    const previous = this.checkpointAppliedFor;
    this.checkpointAppliedFor = documentId;
    if (previous && this.narrPhase === 'playing') {
      this.narrStartGen++;
      this.narrPlaying = false;
      void this.narrator.cancel();
      void this.narracionFg.stop();
    }
    if (this.narrSupported) void this.loadNarrVoices();
    const checkpoint = parseReadAloudCheckpoint(
      this.readReadAloudCheckpoint(),
      documentId,
    );
    if (!checkpoint) {
      this.narrPhase = 'idle';
      this.narrPlaying = false;
      this.narrIndex = 0;
      return;
    }
    this.narrIndex = checkpoint.unitIndex;
    this.narrRate = this.narrPrefs.rate;
    this.narrPhase = 'paused';
    this.narrPlaying = false;
  }

  get narrRateLabel(): string {
    return `${this.narrRate}×`;
  }

  get documentTitle(): string {
    return (
      this.document?.title ||
      this.document?.nombre ||
      this.meta?.title ||
      this.document?.id ||
      ''
    );
  }

  /** Título compacto para la fbar (diseño 2B). */
  get headerTitle(): string {
    return this.document?.shortTitle || this.documentTitle;
  }

  /** 5D wbar: «Laudato Si' · Capítulo…» */
  get readerChromeTitle(): string {
    const base = this.headerTitle;
    if (this.rangoLabel) return `${base} · ${this.rangoLabel}`;
    return base;
  }

  get meta() {
    const id = this.document?.id;
    return id ? this.corpus.getMeta(id) : undefined;
  }

  private speechLang(): string {
    return speechLangForDocumentLocale(
      this.meta?.locale ?? this.document?.locale,
    );
  }

  private speechPrepOpts(): { lang: string } {
    return { lang: this.speechLang() };
  }

  private armSleepTimer(): void {
    this.clearSleepTimer();
    const ms = sleepDurationMs(this.narrSleepMode);
    if (ms == null || this.narrPhase !== 'playing') return;
    const id = ++this.sleepTimerId;
    this.sleepTimer = setTimeout(() => {
      this.sleepTimer = null;
      if (
        !sleepFireIsCurrent({
          liveId: this.sleepTimerId,
          firedId: id,
          mode: this.narrSleepMode,
          phase: this.narrPhase,
        })
      ) {
        return;
      }
      this.zone.run(() => this.pauseNarrator());
    }, ms);
  }

  private clearSleepTimer(): void {
    this.sleepTimerId++;
    if (this.sleepTimer) {
      clearTimeout(this.sleepTimer);
      this.sleepTimer = null;
    }
  }

  private markNarrProgrammaticScroll(): void {
    this.narrProgrammaticScroll = true;
    if (this.narrProgrammaticTimer) clearTimeout(this.narrProgrammaticTimer);
    this.narrProgrammaticTimer = setTimeout(() => {
      this.narrProgrammaticTimer = null;
      this.narrProgrammaticScroll = false;
    }, 450);
  }

  private noteNarrManualScroll(): void {
    if (this.narrPhase !== 'playing' && this.narrPhase !== 'paused') return;
    this.followScroll = followAfterScroll({
      state: this.followScroll,
      fromNarrator: this.narrProgrammaticScroll,
      activeVisible: this.narrUnitVisible(this.narrIndex),
    });
  }

  private narrUnitVisible(index: number): boolean {
    if (typeof document === 'undefined' || typeof window === 'undefined') {
      return false;
    }
    const el = document.querySelector(`app-punto[data-idx="${index}"]`);
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    const height = window.innerHeight || 0;
    return rect.bottom > 0 && rect.top < height;
  }

  private startNarrHighlight(): void {
    this.stopNarrHighlight();
    ensureNarrSentenceHighlightStyle();
    this.paintNarrSentence();
    if (typeof setInterval !== 'function') return;
    this.narrHighlightTimer = setInterval(() => this.paintNarrSentence(), 240);
  }

  private stopNarrHighlight(): void {
    if (this.narrHighlightTimer) {
      clearInterval(this.narrHighlightTimer);
      this.narrHighlightTimer = null;
    }
    this.clearNarrSentenceHighlight();
  }

  private paintNarrSentence(): void {
    if (this.narrPhase !== 'playing' || this.screenOff()) {
      this.clearNarrSentenceHighlight();
      return;
    }
    const highlights = narrHighlightRegistry();
    if (!highlights) return;
    const host = document.querySelector(
      `app-punto[data-idx="${this.narrIndex}"]`,
    );
    if (!host) {
      this.clearNarrSentenceHighlight();
      return;
    }
    const visual = (host.textContent || '').replace(/\s+/g, ' ').trim();
    const sentences = splitSpeechSentences(visual);
    if (!sentenceHighlightAllowed(sentences, visual.length)) {
      this.clearNarrSentenceHighlight();
      return;
    }
    const spoken = this.narrator.speakLiveText();
    const cursor = this.narrator.speakCursor();
    const ratio =
      spoken.length > 0 ? Math.min(1, Math.max(0, cursor / spoken.length)) : 0;
    const visualIndex = Math.floor(ratio * visual.length);
    const sentence = sentences[sentenceIndexAtChar(sentences, visualIndex)];
    const range = this.rangeForSentence(host, sentence.text);
    if (!range) {
      this.clearNarrSentenceHighlight();
      return;
    }
    const HighlightCtor = narrHighlightCtor();
    if (!HighlightCtor) return;
    highlights.set('dv-narr-sentence', new HighlightCtor(range));
  }

  private rangeForSentence(host: Element, sentence: string): Range | null {
    const needle = sentence.replace(/\s+/g, ' ').trim();
    if (!needle) return null;
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    let joined = '';
    let node: Node | null;
    while ((node = walker.nextNode())) {
      nodes.push(node as Text);
      joined += node.textContent || '';
    }
    const flat = joined.replace(/\s+/g, ' ');
    const at = flat.indexOf(needle);
    if (at < 0) return null;
    const start = this.pointInTextNodes(nodes, at);
    const end = this.pointInTextNodes(nodes, at + needle.length);
    if (!start || !end) return null;
    const range = document.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
    return range;
  }

  private pointInTextNodes(
    nodes: Text[],
    flatIndex: number,
  ): { node: Text; offset: number } | null {
    let seen = 0;
    let lastSpace = false;
    for (const node of nodes) {
      const raw = node.textContent || '';
      for (let i = 0; i < raw.length; i++) {
        const space = /\s/.test(raw.charAt(i));
        if (space) {
          if (lastSpace) continue;
          if (seen === flatIndex) return { node, offset: i };
          seen++;
          lastSpace = true;
          continue;
        }
        lastSpace = false;
        if (seen === flatIndex) return { node, offset: i };
        seen++;
      }
    }
    const last = nodes[nodes.length - 1];
    if (last && flatIndex >= seen) {
      return { node: last, offset: (last.textContent || '').length };
    }
    return null;
  }

  private clearNarrSentenceHighlight(): void {
    try {
      narrHighlightRegistry()?.delete('dv-narr-sentence');
    } catch {
      /* Highlight API ausente */
    }
  }

  get canLoadBefore(): boolean {
    return this.actual_inferior_limit > 0;
  }

  get canLoadNext(): boolean {
    const len = this.document?.documento.length ?? 0;
    return this.actual_superior_limit < len;
  }

  unitHasReadableBody = unitHasReadableBody;

  /** rhead: rango del tramo cargado, p. ej. «Nº 17–19» o «Gn 1, 1–24». */
  get rangoLabel(): string {
    return formatReaderRange(
      this.document?.documento,
      this.actual_inferior_limit,
      this.actual_superior_limit,
    );
  }

  get rangoIsCite(): boolean {
    return /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]/.test(this.rangoLabel) &&
      !this.rangoLabel.startsWith('Nº');
  }

  /** Cuerpo del párrafo visible. Vacío si todavía no hay unidad. */
  get relatedSeed(): string {
    const unit = this.document?.documento?.[this.visibleIndex];
    return String(unit?.contenido || '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /** rfoot izquierda: «Nº 73 de 5.092» o «Gn 1, 1 de 35.645». */
  get posLabel(): string {
    const total = this.document?.documento.length ?? 0;
    return formatReaderPosition(
      this.document?.documento,
      this.visibleIndex,
      total,
    );
  }

  /** rfoot derecha: porcentaje estimado. */
  get percent(): number {
    const total = this.document?.documento.length ?? 0;
    if (!total) return 0;
    return Math.min(
      100,
      Math.max(0, Math.round(((this.visibleIndex + 1) / total) * 100))
    );
  }

  /** 4B: «Laudato Si' · Nº 91». */
  get notaMeta(): string {
    if (this.selUnitIndex == null) return this.headerTitle;
    return `${this.headerTitle} · Nº ${this.unidadLabelAt(this.selUnitIndex)}`;
  }

  goBack(): void {
    if (this.navigationService.canGoBack()) {
      this.navigationService.goBack();
      return;
    }
    const id = this.document?.id;
    if (id) {
      // Corpus → /documento/:id; saint bio → /santoral/:saintId (not broken 2A).
      this.router.navigate(coverNavCommandsForDocumentId(id));
    } else {
      this.navigationService.go_to_documents();
    }
  }

  goBackFromRef(): void {
    this.navigationService.goBack();
  }

  closeVocab(): void {
    this.vocabOpen = false;
  }

  /** Abre o cierra el sheet del índice. No navega a la ficha del documento. */
  toggleIndex(): void {
    if (this.indexOpen) {
      this.closeIndex();
      return;
    }
    this.openIndex();
  }

  closeIndex(): void {
    this.indexOpen = false;
    this.indexLoadSub?.unsubscribe();
    this.indexLoadSub = null;
  }

  get indexEmptyHint(): string {
    return this.i18n.t('reader.index_empty');
  }

  /** Salto desde una fila del índice: misma obra, sin apilar cita. */
  onSelectIndex(entry: TocEntry): void {
    const id = this.document?.id;
    if (!id || typeof entry?.unitIndex !== 'number') return;
    this.closeIndex();
    this.navigationService.openReading(id, {
      unitIndex: entry.unitIndex,
      stack: 'keep',
    });
  }

  private openIndex(): void {
    const id = this.document?.id;
    if (!id) return;
    // Cuerpo completo para landmarks; ensureWindow puede dejar agujeros.
    if (this.document?.partial || !this.chapters.length) {
      this.indexLoadSub?.unsubscribe();
      this.indexLoadSub = this.corpus.ensureLoaded(id).subscribe({
        next: (loaded) => {
          if (this.document?.id !== id) return;
          this.applyToc(loaded.documento, id, loaded.meta.kind);
        },
        error: () => {
          if (this.document?.id !== id) return;
          this.rebuildChaptersFromWindow();
        },
      });
      return;
    }
    this.indexOpen = true;
  }

  private rebuildChaptersFromWindow(): void {
    const id = this.document?.id;
    if (!id || !this.document?.documento) {
      this.chapters = [];
      this.indexOpen = true;
      return;
    }
    const meta = this.corpus.getMeta(id);
    this.applyToc(this.document.documento, id, meta?.kind);
  }

  /**
   * Auto TOC, then cite-map book landmarks when the translation dropped
   * `biblia` (Bible EN). Opens the sheet when ready.
   */
  private applyToc(
    units: Article[] | null | undefined,
    documentId: string,
    kind?: string | null,
  ): void {
    const built = buildDocumentToc(units, {
      documentId,
      kind: kind || undefined,
    });
    if (built.length || (kind || '').toLowerCase() !== 'bible') {
      this.chapters = built;
      this.indexOpen = true;
      return;
    }
    this.indexLoadSub?.unsubscribe();
    this.indexLoadSub = this.corpus.ensureCiteMap(documentId).subscribe({
      next: (map) => {
        if (this.document?.id !== documentId) return;
        const fromMap = buildBibleTocFromCiteMap(map);
        this.chapters = fromMap.length ? fromMap : built;
        this.indexOpen = true;
      },
      error: () => {
        if (this.document?.id !== documentId) return;
        this.chapters = built;
        this.indexOpen = true;
      },
    });
  }

  togglePrefs(): void {
    this.prefsOpen = !this.prefsOpen;
  }

  decreaseFont(): void {
    this.readerPrefs.bumpFontSize(-1);
  }

  increaseFont(): void {
    this.readerPrefs.bumpFontSize(1);
  }

  get lineHeightLabel(): string {
    return this.prefs.lineHeight.toFixed(2);
  }

  bumpLine(direction: number): void {
    const step = direction < 0 ? -0.05 : 0.05;
    this.readerPrefs.update({
      lineHeight: Math.round((this.prefs.lineHeight + step) * 100) / 100,
    });
  }

  bumpMeasure(direction: number): void {
    const step = direction < 0 ? -5 : 5;
    this.readerPrefs.update({ maxWidthCh: this.prefs.maxWidthCh + step });
  }

  bumpMargin(direction: number): void {
    const step = direction < 0 ? -2 : 2;
    this.readerPrefs.update({ marginPx: this.prefs.marginPx + step });
  }

  openJump(): void {
    this.jumpOpen = true;
    this.jumpError = '';
  }

  closeJump(): void {
    this.jumpOpen = false;
    this.jumpError = '';
  }

  submitJump(): void {
    const id = this.document?.id;
    if (!id) return;
    this.corpus.ensureLoaded(id).subscribe({
      next: (loaded) => {
        if (this.document?.id !== id) return;
        const idx = findUnitIndexForJump(loaded.documento, this.jumpQuery);
        if (idx == null) {
          this.jumpError = this.t('reader.jump_missing');
          return;
        }
        this.closeJump();
        this.navigationService.openReading(id, {
          unitIndex: idx,
          stack: 'keep',
        });
      },
      error: () => {
        this.jumpError = this.t('reader.jump_missing');
      },
    });
  }

  openStudy(): void {
    this.studyOpen = true;
    this.exportMsg = '';
  }

  closeStudy(): void {
    this.studyOpen = false;
  }

  get documentNotes() {
    const id = this.document?.id;
    if (!id) return [];
    return this.anotaciones.snapshot.filter((a) => a.documentId === id);
  }

  openDocumentNote(unitIndex: number): void {
    const id = this.document?.id;
    if (!id) return;
    this.closeStudy();
    this.navigationService.openReading(id, { unitIndex, stack: 'keep' });
  }

  async exportDocumentNotes(): Promise<void> {
    const body = formatAnotacionesExport(this.documentNotes);
    if (!body) {
      this.exportMsg = this.t('reader.export_empty');
      return;
    }
    const id = this.document?.id || 'lectura';
    let native = false;
    try {
      native = Capacitor.isNativePlatform();
    } catch {
      native = false;
    }
    const result = await saveLocalText(`dv-notas-${id}.txt`, body, { native });
    this.exportMsg = this.t(exportOutcomeKey(result));
  }

  setTheme(theme: ReaderTheme): void {
    this.readerPrefs.setTheme(theme);
  }

  setFont(font: ReaderFont): void {
    this.readerPrefs.setFont(font);
  }

  resetPrefs(): void {
    this.readerPrefs.reset();
  }

  /** 3F: mantener pantalla encendida (misma preferencia que Ajustes). */
  toggleKeepAwake(): void {
    this.readerPrefs.update({ keepAwake: !this.prefs.keepAwake });
  }

  // ------------------------------------------------------------------
  // 4A · Selección de texto
  // ------------------------------------------------------------------

  subrayar(): void {
    if (!this.saveAnnotation('subrayado')) return;
    this.flashFeedback('Subrayado guardado');
    this.dismissSelection();
  }

  abrirNota(): void {
    if (this.selUnitIndex == null || !this.selExcerpt) return;
    this.notaText = '';
    this.notaOpen = true;
    this.selHold = false;
    this.selPop = null;
  }

  cancelarNota(): void {
    this.notaOpen = false;
    this.dismissSelection();
  }

  /** 4B: «Solo subrayar» (true) o «Guardar nota». */
  guardarNota(soloSubrayar = false): void {
    const texto = this.notaText.trim();
    const kind = soloSubrayar || !texto ? 'subrayado' : 'nota';
    if (!this.saveAnnotation(kind, kind === 'nota' ? texto : undefined)) {
      this.notaOpen = false;
      this.dismissSelection();
      return;
    }
    this.notaOpen = false;
    this.flashFeedback(kind === 'nota' ? 'Nota guardada' : 'Subrayado guardado');
    this.dismissSelection();
  }

  async copiarSeleccion(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.selExcerpt);
      this.flashFeedback('Copiado');
    } catch {
      this.flashFeedback('No se pudo copiar');
    }
    this.dismissSelection();
  }

  async compartirSeleccion(): Promise<void> {
    const text = `«${this.selExcerpt}» — ${this.documentTitle}`;
    const nav = navigator as Navigator & {
      share?: (data: { text: string; title?: string }) => Promise<void>;
    };
    try {
      if (nav.share) {
        await nav.share({ text, title: this.documentTitle });
      } else {
        await navigator.clipboard.writeText(text);
        this.flashFeedback('Copiado para compartir');
      }
    } catch {
      // Cancelado por el usuario.
    }
    this.dismissSelection();
  }

  private evaluateSelection(): void {
    const sel = typeof window !== 'undefined' ? window.getSelection() : null;
    const collapsed = !sel || sel.isCollapsed || sel.rangeCount === 0;
    const phase = keepSelectionPopoverOnCollapse({
      notaOpen: this.notaOpen,
      holdingClearedSelection: this.selHold,
      selectionCollapsed: collapsed,
    });
    if (phase === 'ignore') return;
    if (phase === 'dismiss') {
      this.selPop = null;
      return;
    }
    if (!sel) return;
    const text = sel.toString().trim();
    if (!text || text.length < 3) {
      this.selHold = false;
      this.selPop = null;
      return;
    }
    const range = sel.getRangeAt(0);
    const node = range.commonAncestorContainer;
    const el = node instanceof Element ? node : node.parentElement;
    const puntoEl = el?.closest?.('[data-unit]') ?? null;
    if (!puntoEl || !this.host.nativeElement.contains(puntoEl)) {
      this.selHold = false;
      this.selPop = null;
      return;
    }
    const unit = Number(puntoEl.getAttribute('data-unit'));
    if (!Number.isFinite(unit)) {
      this.selHold = false;
      this.selPop = null;
      return;
    }
    const rect = range.getBoundingClientRect();
    const width = typeof window !== 'undefined' ? window.innerWidth : 360;
    this.selExcerpt = clipSelectionExcerpt(text);
    this.selUnitIndex = unit;
    this.selPop = selectionPopoverPosition(rect, width);
    // Chrome Android ActionMode cannot be suppressed while a Selection is
    // live; clearing it dismisses the native menu. Excerpt stays for actions.
    if (shouldClearNativeSelectionMenu(this.selectionMenuEnv())) {
      this.selHold = true;
      sel.removeAllRanges();
    } else {
      this.selHold = false;
    }
  }

  private saveAnnotation(kind: 'subrayado' | 'nota', nota?: string): boolean {
    const id = this.document?.id;
    if (!id || this.selUnitIndex == null || !this.selExcerpt) return false;
    this.anotaciones.add({
      documentId: id,
      unitIndex: this.selUnitIndex,
      unitLabel: this.unidadLabelAt(this.selUnitIndex),
      excerpt: this.selExcerpt,
      nota,
      kind,
    });
    return true;
  }

  private dismissSelection(): void {
    this.selHold = false;
    if (typeof window !== 'undefined') {
      window.getSelection()?.removeAllRanges();
    }
    this.selPop = null;
    this.selExcerpt = '';
    this.selUnitIndex = null;
  }

  private flashFeedback(msg: string): void {
    this.selFeedback = msg;
    if (this.feedbackTimer) clearTimeout(this.feedbackTimer);
    this.feedbackTimer = setTimeout(() => {
      this.feedbackTimer = null;
      this.selFeedback = null;
    }, 1800);
  }

  // ------------------------------------------------------------------
  // Carga de documento y contexto
  // ------------------------------------------------------------------

  load_data() {
    const arrival = parseArrival({
      documentId:
        this.route.snapshot.paramMap.get('documento') ??
        this.route.snapshot.paramMap.get('id'),
      unit: this.route.snapshot.paramMap.get('unit'),
      legacyUser: this.route.snapshot.paramMap.get('user'),
      resume: this.navigationService.resume(),
    });

    if (arrival.kind === 'invalid') {
      this.loadSub?.unsubscribe();
      this.loadSub = null;
      this.clearSlowLoad();
      this.loading = false;
      this.load_error =
        'No hay documento seleccionado. Vuelve al listado o a la búsqueda.';
      this.document = undefined;
      this.actual_articles = [];
      return;
    }

    if (arrival.kind === 'redirect') {
      this.navigationService.replaceWith(arrival.cite);
      return;
    }

    const place = arrival.cite;
    const generation = this.navigationService.seenRoute(place);
    const key = documentIdKey(place.documentId);
    if (this.document?.id === key) {
      const rendered = this.actual_articles.some(
        (article) => article.article.index_array === place.unitIndex,
      );
      const action = routeFocusAction({
        sameDocument: true,
        routeUnit: place.unitIndex,
        reportedUnit: this.reportedUnit,
        rendered,
      });
      if (action === 'keep') {
        this.paintGeneration = generation;
        this.focusIndex = place.unitIndex;
        return;
      }
      this.focusUnit(place, generation);
      return;
    }

    this.reportedUnit = null;
    this.pendingAnchor = null;
    this.pendingGrow = false;
    this.growBurst = 0;
    this.settleGen++;
    this.loadSub?.unsubscribe();
    this.closeIndex();
    this.chapters = [];
    this.loading = true;
    this.slowLoad = false;
    this.load_error = null;
    this.armSlowLoad();
    const radius = CONTEXT_SIZE + this.quantity_to_load;
    this.loadSub = this.corpus
      .ensureWindow(key, place.unitIndex, radius)
      .subscribe({
        next: (loaded) => {
          if (this.navigationService.generation !== generation) return;
          if (!sameCite(this.navigationService.routeCite, place)) return;
          const doc = this.corpus.toIndiceDocumentos(loaded);
          this.clearSlowLoad();
          this.loading = false;
          this.adoptDocument(doc, () => this.focusUnit(place, generation));
        },
        error: (err) => {
          if (this.navigationService.generation !== generation) return;
          if (!sameCite(this.navigationService.routeCite, place)) return;
          this.clearSlowLoad();
          this.loading = false;
          this.load_error =
            err?.message ?? `No se pudo cargar el documento: ${key}`;
          console.error(err);
        },
      });
  }

  /** Move the window to this unit. Does not subscribe when the book is loaded. */
  private focusUnit(place: Cite, generation: number): void {
    this.paintGeneration = generation;
    const units = this.document?.documento;
    const unitIndex =
      parseUnitIndex(
        units ? readingAnchorIndex(units, place.unitIndex) : place.unitIndex,
      ) ?? place.unitIndex;
    this.focusIndex = unitIndex;
    this.visibleIndex = unitIndex;
    const rendered = this.actual_articles.some(
      (article) => article.article.index_array === unitIndex,
    );
    if (!rendered) this.rebuildWindow();
    const terms = this.navigationService.highlightFor(place);
    const focus = this.actual_articles.find(
      (article) => article.article.index_array === unitIndex,
    );
    if (focus && terms?.length) {
      focus.terms_pure = [...terms];
    }
    this.visibleIndex = unitIndex;
    this.pinnedUnit = unitIndex;
    this.pinScrolled = false;
    this.reportVisible(place);
    this.scrollPinnedUnitIntoView(unitIndex);
    this.restoreReadAloudIfNeeded();
    this.maybeAutoNarr();
  }

  /**
   * Put the route unit on screen. Instant, so the spy does not walk
   * through the units that were painted above it.
   */
  private scrollPinnedUnitIntoView(unit: UnitIndex, attempt = 0): void {
    const wait = attempt === 0 ? 0 : 50;
    setTimeout(() => {
      if (this.closing || this.pinnedUnit !== unit) return;
      const units = this.document?.documento;
      const target = units ? readingAnchorIndex(units, unit) : unit;
      const el = this.host.nativeElement.querySelector(
        `app-punto[data-unit="${target}"]`,
      );
      if (!el) {
        if (attempt < 40) this.scrollPinnedUnitIntoView(unit, attempt + 1);
        return;
      }
      this.pinScrolled = true;
      this.armJumpGuard();
      el.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' });
    }, wait);
  }

  /**
   * `pending` until the pin has been scrolled into place.
   * `visible` while any pixel of that unit is on screen.
   * `hidden` only after it has left, so an earlier spy cannot steal the URL.
   */
  private pinView(): 'pending' | 'visible' | 'hidden' {
    const pinned = this.pinnedUnit;
    if (pinned == null || !this.pinScrolled) return 'pending';
    const units = this.document?.documento;
    const target = units ? readingAnchorIndex(units, pinned) : pinned;
    const el = this.host.nativeElement.querySelector(
      `app-punto[data-unit="${target}"]`,
    );
    if (!el || typeof window === 'undefined') return 'pending';
    const rect = el.getBoundingClientRect();
    const height = window.innerHeight || 0;
    if (rect.bottom > 0 && rect.top < height) return 'visible';
    return 'hidden';
  }

  private armSlowLoad(): void {
    if (this.slowLoadTimer) clearTimeout(this.slowLoadTimer);
    this.slowLoadTimer = setTimeout(() => {
      this.slowLoadTimer = null;
      this.slowLoad = true;
    }, SLOW_LOAD_MS);
  }

  private clearSlowLoad(): void {
    if (this.slowLoadTimer) {
      clearTimeout(this.slowLoadTimer);
      this.slowLoadTimer = null;
    }
    this.slowLoad = false;
  }

  /**
   * The context for the article is the n articles before and after
   * the focused index in the document.
   */
  private rebuildWindow(): void {
    let inferior_limit = this.focusIndex - CONTEXT_SIZE;
    inferior_limit = inferior_limit < 1 ? 0 : inferior_limit;

    const document_length = this.document?.documento.length ?? 0;
    let superior_limit = this.focusIndex + CONTEXT_SIZE;
    superior_limit =
      superior_limit <= document_length ? superior_limit : document_length;

    this.actual_inferior_limit = inferior_limit;
    this.actual_superior_limit = superior_limit;
    this.fillWindowIfNeeded(() => this.scheduleSettle(null, true));
  }

  /** 5C → 5D: si se pidió «Escuchar con narrador», arrancar al cargar. */
  private maybeAutoNarr(): void {
    try {
      if (sessionStorage.getItem('dv.autoNarr') === '1') {
        sessionStorage.removeItem('dv.autoNarr');
        setTimeout(() => this.startNarrator(), 400);
      }
    } catch {
      // ignore
    }
  }

  load_before() {
    this.extendWindow('up');
  }

  load_next() {
    this.extendWindow('down');
  }

  /**
   * Append ahead, or prepend behind, without recentering.
   * Downward extends never drop the units the reader is moving into.
   */
  private extendWindow(direction: 'down' | 'up'): void {
    const total = this.document?.documento.length ?? 0;
    const holdUnit =
      this.pinnedUnit != null ? this.pinnedUnit : this.firstVisibleUnit();
    const next = extendRenderedRange(
      { lo: this.actual_inferior_limit, hi: this.actual_superior_limit },
      total,
      this.quantity_to_load,
      direction,
      READER_MAX_RENDERED,
      holdUnitForExtend(holdUnit),
    );
    if (
      next.lo === this.actual_inferior_limit &&
      next.hi === this.actual_superior_limit
    ) {
      return;
    }
    const anchor = this.captureAnchor(next.lo, next.hi);
    this.actual_inferior_limit = next.lo;
    this.actual_superior_limit = next.hi;
    this.fillWindowIfNeeded(() =>
      this.scheduleSettle(anchor, direction === 'down'),
    );
  }

  private fillWindowIfNeeded(done?: () => void): void {
    const doc = this.document;
    if (!doc?.id) {
      this.actual_articles = this._get_articles(
        this.actual_inferior_limit,
        this.actual_superior_limit
      );
      done?.();
      return;
    }
    const from = this.actual_inferior_limit;
    const to = this.actual_superior_limit;
    const holes = this.windowHasHoles(from, to);
    if (!holes && !doc.partial) {
      this.actual_articles = this._get_articles(from, to);
      done?.();
      return;
    }
    const key = doc.id;
    this.sub.add(
      this.corpus.ensureUnits(doc.id, from, to).subscribe({
        next: (fresh) => {
          if (this.document?.id !== key) return;
          const mapped = this.corpus.toIndiceDocumentos(fresh);
          this.adoptDocument(mapped, () => {
            this.actual_articles = this._get_articles(
              this.actual_inferior_limit,
              this.actual_superior_limit,
            );
            const id = parseDocumentId(mapped.id);
            const visible = parseUnitIndex(this.visibleIndex);
            const focus = parseUnitIndex(this.focusIndex);
            if (id && visible != null && focus != null && !this.closing) {
              this.reportVisible(
                cite(id, unitToReportAfterFill(visible, focus)),
              );
            }
            done?.();
          });
        },
        error: (err) => {
          console.error(err);
          done?.();
        },
      })
    );
  }

  private windowHasHoles(from: number, to: number): boolean {
    const arr = this.document?.documento;
    if (!arr) return true;
    for (let i = from; i < to && i < arr.length; i++) {
      if (!arr[i]) return true;
    }
    return false;
  }

  trackByArticle(_i: number, info: ArticleInfo): number | string {
    return info?.article?.index_array ?? _i;
  }

  private citeMapStamp: BibleCiteMap | null | undefined;
  private citeMapStampDoc = '';

  /**
   * Adopt a loaded body. Bible translations without `biblia` get structure
   * from the Spanish cite-map (same indexes) so headers are not «Nº 0».
   */
  private adoptDocument(
    doc: NonNullable<typeof this.document>,
    then?: () => void,
  ): void {
    const docId = doc.id || '';
    const kind = (this.corpus.getMeta(docId)?.kind || '').toLowerCase();
    const sample = doc.documento?.find((u) => !!u);
    const needsStamp = kind === 'bible' && !!sample && !sample.biblia?.libro;
    if (!needsStamp || !docId) {
      this.document = doc;
      then?.();
      return;
    }
    if (this.citeMapStampDoc === docId && this.citeMapStamp) {
      this.document = {
        ...doc,
        documento: stampAllUnitsFromCiteMap(doc.documento, this.citeMapStamp),
      };
      then?.();
      return;
    }
    this.document = doc;
    then?.();
    this.sub.add(
      this.corpus.ensureCiteMap(docId).subscribe({
        next: (map) => {
          if (this.document?.id !== docId || !map) return;
          this.citeMapStamp = map;
          this.citeMapStampDoc = docId;
          const current = this.document;
          this.document = {
            ...current,
            documento: stampAllUnitsFromCiteMap(current.documento, map),
          };
          this.actual_articles = this._get_articles(
            this.actual_inferior_limit,
            this.actual_superior_limit,
          );
        },
      }),
    );
  }

  /** Etiqueta de unidad para un índice global del documento. */
  private unidadLabelAt(index: number): string {
    return readerPlaceLabel(this.document?.documento, index);
  }

  private unidadLabelDe(info: ArticleInfo | undefined): string {
    const art = info?.article;
    if (!art) return '';
    return unitDisplayLabel(
      art,
      typeof art.index_array === 'number' ? art.index_array : undefined,
    );
  }

  /** First unit that still intersects the viewport, or the spied index. */
  private firstVisibleUnit(): number {
    if (typeof window === 'undefined') return this.visibleIndex;
    const pinned = this.pinnedUnit;
    if (pinned != null) {
      const pinnedEl = this.host.nativeElement.querySelector(
        `app-punto[data-unit="${pinned}"]`,
      );
      if (pinnedEl) return pinned;
    }
    const height = window.innerHeight || 0;
    const nodes =
      this.host.nativeElement.querySelectorAll<HTMLElement>('app-punto');
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const rect = node.getBoundingClientRect();
      if (rect.bottom <= 0 || rect.top >= height) continue;
      if (rect.height < 1) continue;
      const unit = Number(node.getAttribute('data-unit'));
      if (!Number.isInteger(unit)) continue;
      if (!unitHasReadableBody(this.document?.documento?.[unit])) continue;
      return unit;
    }
    return this.visibleIndex;
  }

  /** A unit that will still be mounted, measured before the DOM swap. */
  private captureAnchor(
    nextLo: number,
    nextHi: number,
  ): { unit: number; top: number } | null {
    if (typeof window === 'undefined') return null;
    const pinned = this.pinnedUnit;
    if (
      pinned != null &&
      pinned >= nextLo &&
      pinned < nextHi
    ) {
      const pinnedEl = this.host.nativeElement.querySelector<HTMLElement>(
        `app-punto[data-unit="${pinned}"]`,
      );
      if (pinnedEl) {
        return { unit: pinned, top: pinnedEl.getBoundingClientRect().top };
      }
    }
    const nodes =
      this.host.nativeElement.querySelectorAll<HTMLElement>('app-punto');
    const line = window.innerHeight * 0.35;
    let chosen: HTMLElement | null = null;
    let fallback: HTMLElement | null = null;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const unit = Number(node.getAttribute('data-unit'));
      if (!Number.isInteger(unit) || unit < nextLo || unit >= nextHi) continue;
      if (!fallback) fallback = node;
      if (node.getBoundingClientRect().top <= line) chosen = node;
    }
    const el = chosen ?? fallback;
    if (!el) return null;
    const unit = Number(el.getAttribute('data-unit'));
    return { unit, top: el.getBoundingClientRect().top };
  }

  private restoreAnchor(anchor: { unit: number; top: number } | null): void {
    if (!anchor || this.closing || typeof window === 'undefined') return;
    const el = this.host.nativeElement.querySelector(
      `app-punto[data-unit="${anchor.unit}"]`,
    );
    if (!el) return;
    const delta = scrollDeltaToHoldAnchor(
      anchor.top,
      el.getBoundingClientRect().top,
    );
    if (Math.abs(delta) < 0.5) return;
    this.armJumpGuard();
    window.scrollBy(0, delta);
  }

  /** After paint: hold the anchor, then load again if the sentinel is still near. */
  private scheduleSettle(
    anchor: { unit: number; top: number } | null,
    grow: boolean,
  ): void {
    if (anchor && !this.pendingAnchor) this.pendingAnchor = anchor;
    if (grow) this.pendingGrow = true;
    const gen = ++this.settleGen;
    this.settleWaits = 0;
    const run = (): void => {
      if (gen !== this.settleGen || this.closing) return;
      // Let the route jump scrollIntoView land before a grow adjusts scroll.
      if (this.pinnedUnit != null && !this.pinScrolled && this.settleWaits < 40) {
        this.settleWaits++;
        setTimeout(run, 20);
        return;
      }
      this.settleWaits = 0;
      const hold = this.pendingAnchor;
      const doGrow = this.pendingGrow;
      this.pendingAnchor = null;
      this.pendingGrow = false;
      this.restoreAnchor(hold);
      if (this.pinnedUnit != null && this.pinScrolled) {
        const pinnedEl = this.host.nativeElement.querySelector(
          `app-punto[data-unit="${this.pinnedUnit}"]`,
        );
        pinnedEl?.scrollIntoView({
          behavior: 'auto',
          block: 'center',
          inline: 'nearest',
        });
      }
      if (doGrow) this.growIfNeeded();
    };
    this.zone.run(() => {
      requestAnimationFrame(() => {
        requestAnimationFrame(run);
      });
    });
  }

  /**
   * The intersection observer fires when the sentinel enters the margin.
   * It does not fire again while the sentinel stays inside it, so a short
   * page would load one slice and stop. Keep extending until the sentinel
   * is past the lookahead, bounded per gesture.
   */
  private growIfNeeded(): void {
    if (this.closing || this.loading || !this.canLoadNext) return;
    if (this.pinnedUnit != null && !this.pinScrolled) return;
    if (this.growBurst >= READER_GROW_BURST) return;
    const el = this.sentinelEl;
    if (!el || typeof window === 'undefined') return;
    if (el.getBoundingClientRect().top > window.innerHeight + READER_LOOKAHEAD_PX) {
      return;
    }
    this.growBurst++;
    this.load_next();
  }

  /** Carga por tramos al desplazar (diseño 2B: scroll infinito). */
  private attachObserver(el?: HTMLElement): void {
    this.io?.disconnect();
    this.io = undefined;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    this.io = new IntersectionObserver(
      (entries) => {
        if (
          entries.some((entry) => entry.isIntersecting) &&
          this.canLoadNext &&
          !this.loading
        ) {
          this.zone.run(() => this.load_next());
        }
      },
      { rootMargin: `${READER_LOOKAHEAD_PX}px 0px` },
    );
    this.io.observe(el);
  }

  /** Scroll-spy barato: unidad cuyo inicio queda sobre el 35 % del viewport. */
  private updateVisibleUnit(): void {
    if (this.closing || !this.document?.id) return;
    const nodes =
      this.host.nativeElement.querySelectorAll<HTMLElement>('app-punto');
    if (!nodes.length) return;
    const anchor = window.innerHeight * 0.35;
    let chosen: HTMLElement | null = nodes[0] ?? null;
    nodes.forEach((node) => {
      if (node.getBoundingClientRect().top <= anchor) chosen = node;
    });
    const spied = parseUnitIndex(chosen?.getAttribute('data-unit'));
    if (spied == null) return;
    const adopted = adoptSpiedUnit(
      this.pinnedUnit,
      spied,
      this.pinnedUnit == null ? 'hidden' : this.pinView(),
    );
    if (adopted == null) return;
    this.pinnedUnit = null;
    this.pinScrolled = false;
    if (adopted === this.visibleIndex) return;
    this.visibleIndex = adopted;
    this.schedulePersist();
  }

  private schedulePersist(): void {
    if (this.closing) return;
    if (this.persistTimer) clearTimeout(this.persistTimer);
    const adopted = parseUnitIndex(this.visibleIndex);
    if (adopted == null) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      // A new open re-pins. This timer belongs to the unit that left the screen.
      if (this.closing || this.pinnedUnit != null) return;
      const route = this.navigationService.routeCite;
      const key = this.document?.id;
      const routeUnit =
        route && key && documentIdKey(route.documentId) === key
          ? route.unitIndex
          : null;
      this.persistProgress(unitToSave(routeUnit, adopted, false));
    }, 600);
  }

  private persistProgress(unitIndex: number): void {
    const parsed = this.document?.id ? parseDocumentId(this.document.id) : null;
    const spied = parseUnitIndex(unitIndex);
    if (!parsed || spied == null) return;
    const route = this.navigationService.routeCite;
    const routeUnit =
      route && documentIdKey(route.documentId) === documentIdKey(parsed)
        ? route.unitIndex
        : null;
    const unit = this.closing
      ? unitToSave(routeUnit, spied, this.pinnedUnit != null)
      : spied;
    this.reportVisible(cite(parsed, unit), !this.closing);
  }

  /** Write the resume card only when this unit is the one in the loaded book. */
  private reportVisible(place: Cite, replaceRoute = true): void {
    const article = this.document?.documento?.[place.unitIndex];
    if (!article || article.index_array !== place.unitIndex) return;
    this.reportedUnit = place.unitIndex;
    const rawLabel = article.consecutivo;
    const label =
      rawLabel && rawLabel !== 'no-encontrado' ? rawLabel : undefined;
    const count = this.meta?.unitCount;
    const unitCount =
      typeof count === 'number' && Number.isInteger(count) && count > 0
        ? count
        : 0;
    const title = this.meta?.title || this.documentTitle;
    this.navigationService.noteVisible(
      place,
      label ? { title, unitCount, label } : { title, unitCount },
      this.paintGeneration,
      replaceRoute && !this.closing,
    );
  }

  private _get_articles(inferior_limit = 0, superior_limit = 0) {
    const slice =
      this.document?.documento.slice(inferior_limit, superior_limit) ?? [];

    return slice
      .filter((article): article is NonNullable<typeof article> => !!article)
      .map((article) => {
        return { article, terms_pure: [] } as ArticleInfo;
      });
  }
}

/** Angular descarta `::highlight()` en la hoja. El estilo se inyecta una vez. */
function ensureNarrSentenceHighlightStyle(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById('dv-narr-sentence-style')) return;
  const style = document.createElement('style');
  style.id = 'dv-narr-sentence-style';
  style.textContent =
    '::highlight(dv-narr-sentence){background:color-mix(in srgb, var(--reader-highlight, #ffe566) 42%, transparent)}';
  document.head.appendChild(style);
}

function narrHighlightRegistry(): {
  set: (name: string, value: unknown) => void;
  delete: (name: string) => void;
} | null {
  try {
    const registry = (
      CSS as unknown as {
        highlights?: {
          set: (name: string, value: unknown) => void;
          delete: (name: string) => void;
        };
      }
    ).highlights;
    return registry ?? null;
  } catch {
    return null;
  }
}

function narrHighlightCtor(): (new (range: Range) => unknown) | null {
  const ctor = (
    globalThis as unknown as { Highlight?: new (range: Range) => unknown }
  ).Highlight;
  return typeof ctor === 'function' ? ctor : null;
}
