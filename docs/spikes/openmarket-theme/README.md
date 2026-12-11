# OpenMarket theme reference

A reference for the OpenMarket theme part of the app (#498): how <https://openmarket.xyz/chart> looks to a first desktop visitor, as measured colours, fonts and sizes, each mapped to the Vost name it will set. No file under `client/`, `server/` or `shared/` changed, and no OpenMarket code, logo or font file is committed: only values.

## What was captured, and what was not

| | |
|---|---|
| Date | 2026-12-11 |
| URL | <https://openmarket.xyz/chart> (build `37004-c5f91a96`, app version 1.77.695) |
| Theme and appearance | Percept, `dark` appearance (what a first desktop visitor with no stored settings gets) |
| Method | Plain HTTP: the page, its style sheets and `fonts.css` are fetched and their custom properties, font faces and the frame's sizes are read out; the compiled component chunks of the frame (found by file-name prefix through the page's `preload-table-*.js`) are fetched and the ids, classes and component names in their render functions are listed in order |
| Run command | `timeout 300 node docs/spikes/openmarket-theme/probes/fetch-tokens.ts` (about 10 s, needs network) |
| Frame run | 2026-12-11 (sheets `index-jSUunNiC`, `chart-BIWKoRB2`, `Navbar-0yfpfYzU`, `TradeRailShell-DSzb9eW4`; chunks `chart-CIPH1saB`, `Navbar-B7Yiiypk`, `TradeRailShell-CFPQT_dj`; file hashes change with each site build) |

The design brief asked for headless-Chromium screenshots at 1440x900 and 390x844 and `getComputedStyle` readings. The site's bot check (Cloudflare, `cf-mitigated: challenge`) blocks the loop's browser, nobody here controls the site's zone, and the loop does not disguise its browser. The owner therefore narrowed the scope to what plain HTTP gives. The consequences, all deliberate:

- There are no PNG captures of any region at either size. Every region in [`tokens.md`](tokens.md) has its table, but the values come from the site's style sheets, not from rendered pixels. Sizes the sheets do not hold (the right drawer's width, chart-toolbar icon sizes, scale-label sizes) and colours set by script (the accent, candle colours, the canvas drawing) are marked "gap" in the tables.
- The probe is `probes/fetch-tokens.ts`, not a Playwright `capture.ts`, and writes [`raw/openmarket-tokens.json`](raw/openmarket-tokens.json) (custom properties of the `dark`, `gray` and `cream` appearances and `:root`, the Quasar body and button values, the font faces) instead of a computed-style dump. Narrow (390x844) values are not separate: the style sheets hold only phone-specific overrides (navbar 54px, footer 50px, legend font 9px), noted where they apply.
- Percept's own values (the chart ground `#121214`) are declared as fallbacks in the sheets; the rest of Percept's chart palette is set by script and is a gap.

The frame (top bar, chart toolbar, left toolbar, right drawer, footer, phone variants) is read the same way. Its sizes come from the style sheets (`frame.sizes` in the raw file). The placement map in [`tokens.md`](tokens.md) is inferred from the style sheets and the compiled component chunks: the chunks give the order in which each region's controls are rendered (`frame.order`), and where a render function names a component from another chunk the map says so. No screenshot confirms the map (the owner's earlier choice: the site's bot check blocks the loop's browser), so a position may differ from what a browser shows. Only values, selector and id names and order are stored; no OpenMarket style rule or script text is committed.

To close the gaps later, someone with a normal browser captures the regions at both sizes and adds PNGs under `raw/`, or the site allows the probe's browser through its bot check.

## Files

- [`tokens.md`](tokens.md): a table per region (page and text, top bar, left toolbar, chart, right panel, bottom area, menu, dialog, inputs and buttons), the **Frame layout** (sizes of every frame part with sheet and selector, including the phone variants), the **Placement map** (where each Vost frame control goes, by accessible name, with its evidence), the fonts and their licences.
- [`raw/openmarket-tokens.json`](raw/openmarket-tokens.json): the values the probe read (`appearances`, `root`, `quasarBody`, `quasarButton`, `fonts`, and `frame`: `frame.sizes` per region, sheet and selector, `frame.order` per region, `frame.files` the chunks read). The theme test compares `appearances.dark` with `client/src/themes/openmarket.css`.
- [`probes/fetch-tokens.ts`](probes/fetch-tokens.ts): the probe. Erasable TypeScript only (Node 22.18+ type stripping), a 30 s timeout on every request, exits on its own.
