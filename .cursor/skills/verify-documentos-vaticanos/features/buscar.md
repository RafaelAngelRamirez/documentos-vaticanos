# Buscar

Buscar is the corpus search screen. The pages path is `buscar`. The field's accessible name is `Búsqueda en el texto: palabra, frase o intención`. The title in the bar is `Buscar`.

## Sub-features

- `buscar` opens path `buscar` and shows the search field.
- `buscar-query` types a word and shows matches or an empty state. The helper's smoke drive only proves the field is present.
- `buscar-cita` types `Jn 3,16`, `CCE 2270`, `CIC 1055` or `LG 10` and opens that unit offline.
- `buscar-estudio` types `Analisis sobre abrahm el baustista`. `análisis` is study mode, not a search term. A typo correction is visible and can revert to the original query.
- `buscar-byok` is optional. The study pack can ask for a BYOK synthesis. Retrieval stays offline. Biblia Pueblo de Dios is excluded unless the reader opts in. Each claim is labeled `Síntesis IA` and opens the local unit.

## How to get to it (user POV)

- Open `/buscar`.
- On a phone, tap Buscar in the bottom nav.
- On Hoy, submit the search field.
- Use the desktop search entry that routes here, or type the URL.
- Submit a word. Results list document titles the user can open.

## Driving it with dv-verify

Preconditions:

- `dv-verify.mjs doctor` printed `doctor ok` for this run's base URL.
- The browser context is a fresh anonymous session (the helper does this).
- UI locale is the default Spanish catalog (`frontend/src/assets/i18n/es.json`).

- **Open search.** Run `node .cursor/skills/verify-documentos-vaticanos/scripts/dv-verify.mjs drive buscar`. The title `Buscar` is visible and the field `[aria-label="Búsqueda en el texto: palabra, frase o intención"]` is attached.
- **Test.** `yarn test:search-load` covers the load contract (`ensureIndexForLocale` on a query, no `ensureAllLoaded`). `yarn test:search-eval` corre el conjunto anotado. `npm --prefix frontend run test:hybrid-search` cubre modo estudio, citas, alias y typos. The smoke drive does not submit a query.

## Gotchas

- Search may load a large index after the shell paints. The drive waits for the field, not for a hit list.
- A citation query opens `/leyendo/:documentId/u/:unitIndex` through `NavigationService.openReading`. The smoke drive does not type a citation.
- A typo correction is never silent: `[data-testid="buscar-hybrid-notice"]` names the change and `[data-testid="buscar-revert-query"]` restores the original query.
- Deep link `/buscar?q=gracia` must paint shelves. `BuscadorComponent` replays `BuscadorService.terminos` on init because the parent emits before the child subscribes (`EventEmitter` has no replay).
- Cold visit without `reader.prefs.v1` keeps **content** locale `es` even when `navigator.language` is `en-US`. UI may still follow the device. A bare browser must not load `en-*.dvix` for «gracia» and show «0 pasajes en 0 estantes». Explicit `contentLocale: "system"` or `"en"` in prefs still selects the English pack (Playwright «mercy» sets `contentLocale: en`).
- Do not treat the library filter on `/biblioteca` as this screen.
- Canonical open is `loadManifest` only. A lexical word uses the shelf package (`es.json` / `en.json`) and `ensureUnitTexts` for the passages it will paint. `listSearchUniverse` keeps one row per `contentHash` so vatican.va mirrors do not duplicate hits. A point query (`.12`) or the shelf fallback uses `ensureIndexForLocale`, then `ensureLoadedMany` for those hits. Drive fails if the smoke (no query) loads four or more `content.json` bodies (`ensureAllLoaded` is still on `CorpusService`, deprecated), if legacy cursor keys are written, or if `design-product.css` / `design-reading.css` is linked. The Playwright project `mobile-390` tests «gracia no espera el corpus entero» and «mercy en inglés no espera el corpus entero ni duplica sedula» fail if those words request an `index.json`, more than twenty `content.json`, or (for mercy) paint after 10 s. «gracia con navegador en-US sin prefs» fails if a cold visit with `navigator.language=en-US` and empty `reader.prefs.v1` requests `en-base.dvix` or paints zero `.srow`. Do not copy `margin-left: auto` from `.wsearch` in `wbar.component.ts`; the canonical inset is `margin-inline-start: auto`. That physical margin is existing debt and is not a Drive failure yet. See `docs/debt-hotspots.md`.
