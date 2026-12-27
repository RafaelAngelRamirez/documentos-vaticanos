import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { Subscription, firstValueFrom } from 'rxjs';
import { AppFbarComponent } from 'src/app/components/app-fbar/app-fbar.component';
import { BnavComponent } from 'src/app/components/bnav/bnav.component';
import { AuthService } from 'src/app/core/auth/auth.service';
import {
  UpdateAvailable,
} from 'src/app/core/downloads/app-update.logic';
import { AppUpdateService } from 'src/app/core/downloads/app-update.service';
import { CorpusService } from 'src/app/core/corpus/corpus.service';
import { baseManifestIncludesPatristic } from 'src/app/core/corpus/patristic-pack.logic';
import { localeLabel } from 'src/app/core/corpus/document-locale.logic';
import { UiI18nService } from 'src/app/core/i18n/ui-i18n.service';
import { UI_LOCALES } from 'src/app/core/i18n/ui-i18n.logic';
import { BackupService } from 'src/app/services/backup.service';
import { SyncJournalService } from 'src/app/core/sync/sync-journal.service';
import {
  ContentLocalePref,
  ReaderFont,
  ReaderPreferences,
  ReaderPreferencesService,
  ReaderTheme,
  UiLocalePref,
} from 'src/app/services/reader-preferences.service';
import {
  NarratorService,
  NarratorVoice,
  isGrokVoice,
  narrVoicePillLabel,
} from 'src/app/services/narrator.service';
import { speechLangForDocumentLocale } from 'src/app/services/speech-lang.logic';
import {
  cycleListedVoice,
  langPrefixOf,
  pickSavedDeviceVoice,
} from 'src/app/services/narrator-device.logic';
import {
  GrokServerStatus,
  NarratorDevicePrefs,
  NarratorPreferencesService,
  grokStatusLabel,
  maskXaiApiKey,
  resolvePreferredVoice,
} from 'src/app/services/narrator-preferences.service';
import { environment } from 'src/environments/environment';
import {
  DailyNotificationPrefs,
  NotificationPrefsService,
} from 'src/app/core/notifications/notification-prefs.service';
import { DailyNotificationsService } from 'src/app/core/notifications/daily-notifications.service';
import { ByokKeyStore } from 'src/app/core/search/byok-key.store';

interface ThemeOption {
  value: ReaderTheme;
  labelKey: string;
}

/** Pantalla 3H · Perfil y ajustes. */
@Component({
  standalone: true,
  selector: 'app-ajustes',
  imports: [CommonModule, AppFbarComponent, BnavComponent],
  templateUrl: './ajustes.component.html',
  styleUrls: ['./ajustes.component.css'],
})
export class AjustesComponent implements OnInit, OnDestroy {
  prefs: ReaderPreferences = this.readerPrefs.snapshot;

  /** Narrador — preferencias por dispositivo (localStorage). */
  narrPrefs: NarratorDevicePrefs = this.narratorPrefs.snapshot;
  narrVoices: NarratorVoice[] = [];
  narrVoice: NarratorVoice | null = null;
  grokStatus: GrokServerStatus = 'checking';
  grokVoiceCount = 0;
  /** Borrador del campo API key (no se muestra la guardada completa). */
  xaiKeyDraft = '';
  xaiKeyMsg: string | null = null;
  xaiKeyMsgError = false;
  byokSearchDraft = '';
  byokSearchMsg: string | null = null;
  byokSearchMsgError = false;
  byokSearchMasked = '';
  hasByokSearchKey = false;

  /** Orden del diseño 3F + Mono (monocromo oscuro, default). Labels via i18n. */
  readonly themes: ThemeOption[] = [
    { value: 'claro', labelKey: 'settings.theme_claro' },
    { value: 'sepia', labelKey: 'settings.theme_sepia' },
    { value: 'oscuro', labelKey: 'settings.theme_oscuro' },
    { value: 'amoled', labelKey: 'settings.theme_amoled' },
    { value: 'mono', labelKey: 'settings.theme_mono' },
    { value: 'system', labelKey: 'settings.theme_system' },
  ];

  /** Idiomas de interfaz (es / en / zh / hi / ar) — native labels. */
  get uiLocales(): { value: UiLocalePref; label: string }[] {
    return UI_LOCALES.map((code) => ({
      value: code as UiLocalePref,
      label: this.i18n.localeLabel(code),
    }));
  }

  /**
   * Idioma de los textos del corpus (no i18n de la UI).
   * Expandido: system + es/en/zh/hi/ar/la. "System" label tracks UI locale.
   */
  get contentLocales(): { value: ContentLocalePref; label: string }[] {
    return [
      { value: 'system', label: this.t('settings.system') },
      { value: 'es', label: localeLabel('es') },
      { value: 'en', label: localeLabel('en') },
      { value: 'zh', label: localeLabel('zh') },
      { value: 'hi', label: localeLabel('hi') },
      { value: 'ar', label: localeLabel('ar') },
      { value: 'la', label: localeLabel('la') },
    ];
  }

  /** Tick so templates re-evaluate `t()` when locale changes. */
  localeTick = 0;

  private sub = new Subscription();

  private wakeSentinel: { release?: () => Promise<void> } | null = null;

  private readonly visibilityListener = (): void => {
    if (this.prefs.keepAwake && document.visibilityState === 'visible') {
      void this.requestWakeLock();
    }
  };

  /** Sección Datos (F8c): mensaje de estado de export/import. */
  dataMsg: string | null = null;
  dataMsgError = false;
  importando = false;

  /** Actualización de instalador (APK / Electron) — null en web o sin update. */
  appUpdate: UpdateAvailable | null = null;
  readonly localVersion = environment.version || '';

  /** Paquete de patrística: se instala una vez desde un archivo local. */
  patristicStatus = 'Sin instalar';
  patristicError: string | null = null;
  patristicBusy = false;
  /**
   * True when the base manifest already lists the works. The web ship does.
   * The install control stays hidden until this is known, so it does not flash.
   */
  patristicInBase = false;
  patristicShelfReady = false;

  constructor(
    private readerPrefs: ReaderPreferencesService,
    private backup: BackupService,
    private journal: SyncJournalService,
    public auth: AuthService,
    private router: Router,
    private appUpdateSvc: AppUpdateService,
    private narrator: NarratorService,
    private narratorPrefs: NarratorPreferencesService,
    public i18n: UiI18nService,
    private notifSvc: NotificationPrefsService,
    private dailyNotif: DailyNotificationsService,
    private corpus: CorpusService,
    private byokKeys: ByokKeyStore,
  ) {}

  get notifPrefs(): DailyNotificationPrefs {
    void this.localeTick;
    return this.notifSvc.snapshot;
  }

  /** Shortcut used by the template. */
  t(key: string, params?: Record<string, string | number>): string {
    void this.localeTick;
    return this.i18n.t(key, params);
  }

  ngOnInit(): void {
    this.sub.add(
      this.readerPrefs.prefs$.subscribe((p) => {
        this.prefs = p;
      })
    );
    this.sub.add(
      this.i18n.locale$.subscribe((locale) => {
        this.localeTick++;
        void this.refreshNarratorSection(locale);
      })
    );
    this.sub.add(
      this.narratorPrefs.prefs$.subscribe((p) => {
        this.narrPrefs = p;
      })
    );
    this.sub.add(
      this.appUpdateSvc.availableUpdate$.subscribe((u) => {
        this.appUpdate = u;
      })
    );
    document.addEventListener('visibilitychange', this.visibilityListener);
    if (this.prefs.keepAwake) {
      void this.requestWakeLock();
    }
    void this.refreshPatristicPack();
    void this.refreshByokSearchKey();
  }

  async refreshByokSearchKey(): Promise<void> {
    const key = await this.byokKeys.get();
    this.hasByokSearchKey = Boolean(key);
    this.byokSearchMasked = this.byokKeys.mask(key);
  }

  onByokSearchKeyInput(ev: Event): void {
    const el = ev.target as HTMLInputElement;
    this.byokSearchDraft = el?.value ?? '';
  }

  async saveByokSearchKey(): Promise<void> {
    const raw = this.byokSearchDraft.trim();
    if (!raw) {
      this.byokSearchMsg = 'Pega una API key de tu proveedor.';
      this.byokSearchMsgError = true;
      return;
    }
    await this.byokKeys.set(raw);
    this.byokSearchDraft = '';
    this.byokSearchMsg =
      'Clave de síntesis guardada en el almacén seguro de este dispositivo.';
    this.byokSearchMsgError = false;
    await this.refreshByokSearchKey();
  }

  async clearByokSearchKey(): Promise<void> {
    await this.byokKeys.clear();
    this.byokSearchDraft = '';
    this.byokSearchMsg = 'Clave de síntesis eliminada de este dispositivo.';
    this.byokSearchMsgError = false;
    await this.refreshByokSearchKey();
  }

  async refreshPatristicPack(): Promise<void> {
    try {
      const docs = await firstValueFrom(this.corpus.loadManifest());
      this.patristicInBase = baseManifestIncludesPatristic(docs);
      if (this.patristicInBase) {
        this.patristicStatus = '';
        return;
      }
      const status = await this.corpus.patristicPackStatus();
      this.patristicStatus = status.installed
        ? `${status.documentCount} obras en el aparato`
        : 'Sin instalar';
    } catch {
      this.patristicInBase = false;
      this.patristicStatus = 'Sin instalar';
    } finally {
      this.patristicShelfReady = true;
    }
  }

  async onPatristicPack(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    this.patristicBusy = true;
    this.patristicError = null;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const result = await this.corpus.installPatristicZip(bytes);
      if (!result.ok) {
        this.patristicError = result.reason;
      }
      await this.refreshPatristicPack();
    } catch {
      this.patristicError = 'No se pudo instalar el paquete';
    } finally {
      this.patristicBusy = false;
    }
  }

  downloadUpdate(): void {
    if (!this.appUpdate?.downloadUrl) {
      return;
    }
    this.appUpdateSvc.openDownload(this.appUpdate.downloadUrl);
  }

  dismissUpdate(): void {
    if (this.appUpdate?.version) {
      this.appUpdateSvc.dismiss(this.appUpdate.version);
    }
    this.appUpdate = null;
  }

  platformLabel(platform: string | undefined): string {
    switch (platform) {
      case 'apk':
        return 'Android (APK)';
      case 'linux':
        return 'Linux (AppImage)';
      case 'windows':
        return 'Windows';
      default:
        return 'instalador';
    }
  }

  ngOnDestroy(): void {
    this.sub.unsubscribe();
    document.removeEventListener('visibilitychange', this.visibilityListener);
    void this.releaseWakeLock();
  }

  initials(name: string | undefined | null): string {
    const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    return parts
      .slice(0, 2)
      .map((p) => p.charAt(0).toUpperCase())
      .join('');
  }

  bumpFont(delta: number): void {
    this.readerPrefs.bumpFontSize(delta);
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

  setTheme(theme: ReaderTheme): void {
    this.readerPrefs.setTheme(theme);
  }

  setFont(font: ReaderFont): void {
    this.readerPrefs.setFont(font);
  }

  setContentLocale(locale: ContentLocalePref): void {
    this.readerPrefs.setContentLocale(locale);
  }

  setUiLocale(locale: UiLocalePref): void {
    this.i18n.setLocale(locale);
  }

  toggleNotifEnabled(): void {
    const next = !this.notifPrefs.enabled;
    if (next) {
      const any =
        this.notifPrefs.saint ||
        this.notifPrefs.reading ||
        this.notifPrefs.reflection;
      this.notifSvc.update({
        enabled: true,
        saint: any ? this.notifPrefs.saint : true,
        reading: any ? this.notifPrefs.reading : true,
        reflection: any ? this.notifPrefs.reflection : true,
      });
      void this.dailyNotif.requestPermission();
    } else {
      this.notifSvc.update({ enabled: false });
    }
  }

  toggleNotifChannel(channel: 'saint' | 'reading' | 'reflection'): void {
    const cur = this.notifPrefs[channel];
    const patch: Partial<DailyNotificationPrefs> = { [channel]: !cur };
    if (!cur) patch.enabled = true;
    this.notifSvc.update(patch);
    if (!cur) void this.dailyNotif.requestPermission();
  }

  onNotifTime(ev: Event): void {
    const el = ev.target as HTMLInputElement;
    this.notifSvc.update({ time: el?.value || this.notifPrefs.time });
  }

  toggleKeepAwake(): void {
    const next = !this.prefs.keepAwake;
    this.readerPrefs.update({ keepAwake: next });
    if (next) {
      void this.requestWakeLock();
    } else {
      void this.releaseWakeLock();
    }
  }

  /** Ajustes · Narrador: voces Grok en este dispositivo. */
  toggleGrokEnabled(): void {
    this.narratorPrefs.toggleGrokEnabled();
    void this.refreshNarratorSection();
  }

  onXaiKeyInput(ev: Event): void {
    const el = ev.target as HTMLInputElement;
    this.xaiKeyDraft = el?.value ?? '';
  }

  /** Guarda la API key solo en localStorage de este dispositivo. */
  saveXaiApiKey(): void {
    const raw = this.xaiKeyDraft.trim();
    if (!raw) {
      this.xaiKeyMsg = 'Pega una API key de console.x.ai.';
      this.xaiKeyMsgError = true;
      return;
    }
    this.narratorPrefs.setXaiApiKey(raw);
    this.xaiKeyDraft = '';
    this.xaiKeyMsg = 'Clave guardada en este dispositivo (no se sube a la nube).';
    this.xaiKeyMsgError = false;
    void this.refreshNarratorSection();
  }

  clearXaiApiKey(): void {
    this.narratorPrefs.clearXaiApiKey();
    this.xaiKeyDraft = '';
    this.xaiKeyMsg = 'Clave eliminada de este dispositivo.';
    this.xaiKeyMsgError = false;
    void this.refreshNarratorSection();
  }

  get xaiKeyMasked(): string {
    return maskXaiApiKey(this.narrPrefs.xaiApiKey);
  }

  get hasXaiKey(): boolean {
    return Boolean(this.narratorPrefs.xaiApiKey);
  }

  /** Prefijo del idioma de la interfaz. El lector usa el del documento. */
  private narrLangPrefix(locale?: string): string {
    return langPrefixOf(
      speechLangForDocumentLocale(locale || this.prefs.uiLocale),
    );
  }

  /**
   * Mismo ciclo que el lector para las voces del dispositivo.
   * Grok, si está en la lista, entra al final y no pisa la voz offline.
   */
  cycleNarrVoice(): void {
    const next = cycleListedVoice(this.narrVoices, this.narrVoice?.id ?? null);
    if (!next) return;
    this.narrVoice = next;
    if (isGrokVoice(next)) {
      this.narratorPrefs.setVoiceId(next.id);
      return;
    }
    this.narratorPrefs.rememberDeviceVoice(this.narrLangPrefix(), next.id);
  }

  get narrVoiceName(): string {
    return this.narrVoice?.name ?? 'Voz del sistema';
  }

  get narrVoiceShort(): string {
    return narrVoicePillLabel(this.narrVoice, this.narrVoices);
  }

  get grokStatusText(): string {
    return grokStatusLabel(this.grokStatus);
  }

  get narrSupported(): boolean {
    return this.narrator.supported;
  }

  private narrRefreshGen = 0;

  private async refreshNarratorSection(locale?: string): Promise<void> {
    const gen = ++this.narrRefreshGen;
    if (!this.narrator.supported) {
      this.narrVoices = [];
      this.narrVoice = null;
      this.grokStatus = 'offline';
      return;
    }
    this.grokStatus = 'checking';
    const probe = await this.narrator.probeGrokStatus();
    if (gen !== this.narrRefreshGen) return;
    this.grokStatus = probe.status;
    this.grokVoiceCount = probe.voiceCount;
    const prefix = this.narrLangPrefix(locale);
    this.narrVoices = await this.narrator.listVoices(prefix);
    if (gen !== this.narrRefreshGen) return;
    const saved = this.narratorPrefs.voiceId;
    // Catálogo incompleto (Grok sin red, voz de otro motor) no pisa voiceId.
    const resolved = resolvePreferredVoice(this.narrVoices, saved);
    this.narrVoice =
      resolved ??
      pickSavedDeviceVoice(
        this.narrVoices,
        {
          voiceId: saved,
          voiceByLang: this.narratorPrefs.snapshot.voiceByLang,
        },
        prefix,
      );
  }

  exportarDatos(): void {
    try {
      this.backup.exportar();
      this.setDataMsg('Copia de seguridad exportada: revisa tus descargas.');
    } catch {
      this.setDataMsg('No se pudo exportar la copia de seguridad.', true);
    }
  }

  async exportarDiario(): Promise<void> {
    try {
      await this.journal.exportarDelta();
      this.setDataMsg('Diario exportado (.dvdelta): pásalo a otro aparato sin red.');
    } catch {
      this.setDataMsg('No se pudo exportar el diario.', true);
    }
  }

  async onImportarArchivo(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // Permite volver a elegir el mismo archivo.
    if (!file) return;
    this.importando = true;
    try {
      const name = (file.name || '').toLowerCase();
      if (name.endsWith('.dvdelta')) {
        const resumen = await this.journal.importarDelta(file);
        this.setDataMsg(
          `Diario importado (${resumen.aplicadas} operaciones nuevas). La página se recargará…`,
        );
        setTimeout(() => window.location.reload(), 1500);
        return;
      }
      const resumen = await this.backup.importar(file);
      const partes = [`${resumen.anotaciones} anotaciones`];
      partes.push(
        resumen.preferencias
          ? 'preferencias de lectura restauradas'
          : 'sin preferencias en el archivo'
      );
      if (resumen.narrador) {
        partes.push('preferencias del narrador');
      }
      if (resumen.notificaciones) {
        partes.push('notificaciones');
      }
      this.setDataMsg(
        `Datos importados (${partes.join(', ')}). La página se recargará…`
      );
    } catch (e) {
      this.setDataMsg(
        e instanceof Error ? e.message : 'No se pudo importar el archivo.',
        true
      );
    } finally {
      this.importando = false;
    }
  }

  private setDataMsg(msg: string, error = false): void {
    this.dataMsg = msg;
    this.dataMsgError = error;
  }

  goRefs(): void {
    this.router.navigate(['/cuenta/referencias']);
  }

  goThemes(): void {
    this.router.navigate(['/cuenta/temas']);
  }

  goCuenta(): void {
    this.router.navigate(['/cuenta']);
  }

  logout(): void {
    this.auth.logout();
  }

  get previewFontFamily(): string {
    return this.prefs.font === 'serif'
      ? "'EB Garamond', serif"
      : "'IBM Plex Sans', sans-serif";
  }

  private async requestWakeLock(): Promise<void> {
    try {
      const wakeLock = (
        navigator as unknown as {
          wakeLock?: {
            request: (
              type: string
            ) => Promise<{ release?: () => Promise<void> }>;
          };
        }
      ).wakeLock;
      if (!wakeLock) return;
      this.wakeSentinel = await wakeLock.request('screen');
    } catch {
      // Sin soporte o permiso denegado: el ajuste queda guardado igualmente.
    }
  }

  private async releaseWakeLock(): Promise<void> {
    try {
      await this.wakeSentinel?.release?.();
    } catch {
      // noop
    }
    this.wakeSentinel = null;
  }
}
