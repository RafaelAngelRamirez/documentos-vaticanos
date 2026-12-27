import { CommonModule } from '@angular/common';
import { Component, Input, OnDestroy } from '@angular/core';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { UiI18nService } from 'src/app/core/i18n/ui-i18n.service';
import { ROUTE } from 'src/app/services/navigation.service';

export type BnavSection =
  | 'inicio'
  | 'biblioteca'
  | 'buscar'
  | 'historial'
  | 'estudio'
  | 'ajustes'
  | null;

/**
 * Barra de navegación inferior (móvil):
 * Hoy · Biblioteca · Buscar · Estudio · Ajustes.
 * Historial queda en Hoy. Oculta en ≥1024px (ver styles.css).
 */
@Component({
  standalone: true,
  selector: 'app-bnav',
  imports: [CommonModule],
  template: `
    <nav class="bnav" [attr.aria-label]="i18n.t('nav.bottom_aria')">
      <button
        type="button"
        class="bitem"
        [class.on]="section === 'inicio'"
        [attr.aria-current]="section === 'inicio' ? 'page' : null"
        (click)="go(['/', route.inicio])"
      >
        <span class="bico" aria-hidden="true">⌂</span>{{ t('nav.home') }}
      </button>
      <button
        type="button"
        class="bitem"
        [class.on]="section === 'biblioteca'"
        [attr.aria-current]="section === 'biblioteca' ? 'page' : null"
        (click)="go(['/biblioteca'])"
      >
        <span class="bico" aria-hidden="true">▤</span>{{ t('nav.library') }}
      </button>
      <button
        type="button"
        class="bitem"
        data-testid="bnav-buscar"
        [class.on]="section === 'buscar'"
        [attr.aria-current]="section === 'buscar' ? 'page' : null"
        (click)="go(['/buscar'])"
      >
        <span class="bico" aria-hidden="true">⌕</span>{{ t('nav.search') }}
      </button>
      <button
        type="button"
        class="bitem"
        [class.on]="section === 'estudio'"
        [attr.aria-current]="section === 'estudio' ? 'page' : null"
        (click)="go(['/estudios'])"
      >
        <span class="bico" aria-hidden="true">✎</span>{{ t('nav.study') }}
      </button>
      <button
        type="button"
        class="bitem"
        [class.on]="section === 'ajustes'"
        [attr.aria-current]="section === 'ajustes' ? 'page' : null"
        (click)="go(['/ajustes'])"
      >
        <span class="bico" aria-hidden="true">☰</span>{{ t('nav.settings') }}
      </button>
    </nav>
  `,
  styles: [
    `
      button.bitem {
        background: none;
        border: none;
        font-family: inherit;
        min-width: 0;
        padding-left: 2px;
        padding-right: 2px;
        font-size: 10px;
        white-space: nowrap;
      }
    `,
  ],
})
export class BnavComponent implements OnDestroy {
  /** Forzar sección activa; si se omite, se deriva de la URL actual. */
  @Input() current: BnavSection = null;

  route = ROUTE;
  /** Tick so labels re-resolve when locale changes. */
  localeTick = 0;
  private sub = new Subscription();

  constructor(
    private router: Router,
    public i18n: UiI18nService,
  ) {
    this.sub.add(
      this.i18n.locale$.subscribe(() => {
        this.localeTick++;
      }),
    );
  }

  ngOnDestroy(): void {
    this.sub.unsubscribe();
  }

  t(key: string): string {
    void this.localeTick;
    return this.i18n.t(key);
  }

  get section(): BnavSection {
    if (this.current) return this.current;
    const p = (this.router.url || '').split('?')[0].split('#')[0];
    if (p.startsWith('/ajustes')) return 'ajustes';
    if (p.startsWith('/historial')) return 'inicio';
    if (p.startsWith('/buscar')) return 'buscar';
    if (
      p.startsWith('/estudio') ||
      p.startsWith('/aprendizaje') ||
      p.startsWith('/clases')
    ) {
      return 'estudio';
    }
    if (
      p.startsWith('/biblioteca') ||
      p.includes('documentos/listar') ||
      p.startsWith('/padres') ||
      p.startsWith('/papas') ||
      p.startsWith('/doctores') ||
      p.startsWith('/santoral') ||
      p.startsWith('/explorar') ||
      p.startsWith('/cuenta/temas')
    ) {
      return 'biblioteca';
    }
    if (p === '/' || p === '' || p.startsWith(`/${ROUTE.inicio}`)) {
      return 'inicio';
    }
    return null;
  }

  go(commands: unknown[]): void {
    this.router.navigate(commands as never[]);
  }
}
