# Inicio

Hoy is the study home. The path stays `inicio`. It shows the mark DV, the heading Hoy, offline search, continue reading when `dv.lastRead` exists, today's ferial readings, Lectio divina, and the saints of the day. The bottom bar on a phone is Hoy, Biblioteca, Buscar, Estudio, Ajustes. An unknown URL inside the pages router lands here.

## Sub-features

- `inicio` opens `ROUTE.inicio`, which is the path `inicio`.
- `inicio-readings` lists `data-testid="inicio-lecturas"` and a Leer or Escuchar button when the day has readings.
- `inicio-lectio` shows the block `data-testid="inicio-lectio"`.
- `inicio-search` is `data-testid="inicio-search"` and submits to `/buscar`.
- `inicio-continue` is `data-testid="inicio-continue"` when the device has a last-read card.
- `wildcard` is the pages route `**`, which redirects to `/inicio`.

## How to get to it (user POV)

- Open `/inicio`, or tap Hoy in the bottom nav.
- Type a word in the Hoy search field and submit. The app opens `/buscar`.
- Tap Continuar lectura when a last-read card is present. The reader opens at that cite.
- Tap Empezar. The app goes to the library.
- Tap a reading's Leer button when the list is present. The cited verses stay under that row. The URL stays on `/inicio`. While the pack is still arriving the button says `Descargando…`.
- Open any unknown path such as `/no-such-verify-route`. The pages catch-all sends you to Hoy.

## Driving it with dv-verify

Preconditions:

- `dv-verify.mjs doctor` printed `doctor ok` for this run's base URL.
- The browser context is a fresh anonymous session (the helper does this).
- UI locale is the default Spanish catalog (`frontend/src/assets/i18n/es.json`).

- **Open inicio.** Run `node .cursor/skills/verify-documentos-vaticanos/scripts/dv-verify.mjs drive inicio`. The URL contains `/inicio`, the mark `.mark` is present, and the heading `Hoy` is visible (`nav.home`).
- **Unknown path.** Run `node .cursor/skills/verify-documentos-vaticanos/scripts/dv-verify.mjs drive wildcard`. The result URL contains `/inicio` and `Hoy` is visible.

## Gotchas

- `/` is the empty parent route in `app-routing.module.ts`, not a pages path. The pages catch-all is `**`.
- Readings are date-dependent. An empty `data-testid="inicio-lecturas-empty"` is a valid day outside Ordinary Time. Do not fail the welcome screen for that.
- Leer / Escuchar hydrates via `CorpusService.ensureForCitedPassage` (cite-map + chunks) into `resolveCitedPassageFromCite`. With `cite-map.json` present it must not wait on a full bible `content.json` parse.
- An edition without `biblia` (the English pack) still opens only the cited verses: indexes come from the Spanish cite-map, and a missing chunk is read from that pack. The row does not return to Leer with an empty passage.
- Continue reading uses `NavigationService.openReading` and the card in `dv.lastRead`. A fresh drive has no card.
- Empezar stays a button to the library. The drive asserts `Hoy`, not that button.
- Historial is no longer a bottom-nav item. Hoy links to `/historial`.
