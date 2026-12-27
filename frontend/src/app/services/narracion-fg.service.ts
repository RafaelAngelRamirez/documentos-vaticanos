import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { ForegroundService } from '@capawesome-team/capacitor-android-foreground-service';
import { DvTts } from './dv-tts.plugin';

/**
 * 5E · Narración en segundo plano (Android).
 *
 * Mantiene un *foreground service* (tipo `mediaPlayback`, declarado en el
 * AndroidManifest) mientras el narrador lee. Sin él, Android congela el
 * proceso del WebView al apagar la pantalla o pasar la app a segundo plano
 * y la cadena de párrafos se detiene al terminar la locución en curso.
 *
 * En la APK la notificación la publica MediaSession (`DvTts`), con play,
 * pause, anterior y siguiente. El servicio Capawesome queda de respaldo
 * si el plugin no responde.
 *
 * - `start()` es idempotente: se puede invocar en cada párrafo sin coste.
 * - En web / iOS todos los métodos son no-op.
 * - En Android 13+ solicita el permiso de notificaciones la primera vez
 *   (si se deniega, el servicio funciona igual; solo se oculta el aviso).
 */
@Injectable({ providedIn: 'root' })
export class NarracionFgService {
  private static readonly NOTIFICATION_ID = 5150;

  private readonly android = Capacitor.getPlatform() === 'android';
  private active = false;
  private permissionChecked = false;

  /** Arranca (o mantiene) el servicio; `body` es el título del documento. */
  async start(body: string): Promise<void> {
    if (!this.android || this.active) return;
    this.active = true;
    try {
      await this.ensureNotificationPermission();
      try {
        await DvTts.setSession({
          title: body || 'Documentos Vaticanos',
          phase: 'playing',
        });
        return;
      } catch {
        /* plugin ausente: el aviso Capawesome sostiene el proceso */
      }
      await ForegroundService.startForegroundService({
        id: NarracionFgService.NOTIFICATION_ID,
        title: 'Narración en curso',
        body: body || 'Documentos Vaticanos',
        smallIcon: 'ic_stat_narracion',
      });
    } catch {
      // Sin servicio la narración sigue funcionando con la app visible.
      this.active = false;
    }
  }

  /**
   * Suelta el servicio de proceso. La sesión de medios la cierra el
   * narrador (`paused` o `idle`); aquí no se retira, para que la pausa
   * deje play, anterior y siguiente en la notificación y en la pantalla
   * bloqueada.
   */
  async stop(): Promise<void> {
    if (!this.android || !this.active) return;
    this.active = false;
    await ForegroundService.stopForegroundService().catch(() => undefined);
  }

  /** Android 13+: pide permiso de notificaciones una sola vez por sesión. */
  private async ensureNotificationPermission(): Promise<void> {
    if (this.permissionChecked) return;
    this.permissionChecked = true;
    try {
      const { display } = await ForegroundService.checkPermissions();
      // Cualquier estado «prompt*» → pedir; granted/denied → no molestar.
      if (display !== 'granted' && display !== 'denied') {
        await ForegroundService.requestPermissions();
      }
    } catch {
      /* permiso opcional: continuar sin notificación visible */
    }
  }
}
