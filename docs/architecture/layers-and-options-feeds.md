# `desk-layers` and `desk-options` feeds

Moved verbatim from `CLAUDE.md` on 2026-12-13 (the one-layout move, claude.directives #529). Routed from `.main/ARCHITECTURE.md`.

## Map summary

  - **`desk-layers`** (the Layers Heat Map's daily inputs; `verify_jwt` ON like the other anon-callable feeds): every request moves a time-boxed sweep on (one `desk_feed_cache` row per Yahoo symbol,
    `layers:y:<SYM>`; FRED + Fear & Greed in `layers:macro`), and once every symbol is in for the settled session (16:15 ET)
    ONE request assembles `layers:body`, gzipped; it serves the newest body as gzip bytes the page inflates (`deskLayers`,
    `layersDecode`). It scores nothing. Only regex-validated tickers are read from the anon-writable watchlists (≤300).
    **v1 DEPLOYED 2026-11-14** (owner: "Deploy it now" on the offered deploy; `verify_jwt` ON; from `main` at `e1b754d`, PR #373;
    read back byte-identical, 37,793 bytes, md5 `cf57df8b43b6c70a9c2f5098ca61531a`). The first day's sweep on Supabase took
    three requests (7–9 s each) for 633 symbols, session 2026-11-13 (632 carried it, one had no price data); the stored body
    row is 2.7 MB and the reply 2.0 MB of gzip: 561 stocks (503 S&P 500, 58 from the watchlists, each with a sector), 67 left
    out by reason (61 funds, 5 indices, 1 with no price data), FRED's three series to Oct 2026, Fear & Greed to the session; the
    page's own `layersDecode` + `layersScore` scored 558 across the 11 sectors. Then, with the page's publishable key: 200 in
    1.6 s with the same bytes, preflight 200, no key 401, and no error or warning in the function logs. Rollback: set
    `DESK_LAYERS_LIVE` to false (the panel hides, the page stops asking; no deploy); taking the function out of service means
    deleting it in the Supabase dashboard (the tools cannot delete one) and is the owner's call, as is deleting its
    `layers:%` rows in `desk_feed_cache`.
    **v2 DEPLOYED 2026-11-17** (owner: "Deploy it now" on the offered deploy; `verify_jwt` ON as before; Supabase version 2 → 3;
    from `main` at `9cffb18`, the file PR #382, squash `7352133`, left it): 370 sessions kept (was 300) and the watchlist ETFs' bars
    in their own `etfs` list, for the Trading signals panel. Before the deploy the live v2 listing read back byte-identical to the
    v1 file (md5 `cf57df8b43b6c70a9c2f5098ca61531a`); after it, read back byte-identical to `main`'s file (38,482 bytes, md5
    `0b2af8b6cdf38fdf56aac26cedafd048`). Live checks: preflight 200, no key 401, the page's publishable key 200 in 1.4 s with the
    session-2026-11-17 body (561 of 561, 2.0 MB) — a body already built for the target session is served as it is, so the first
    370-session payload is the 2026-11-18 sweep's. Rollback = redeploy `supabase/functions/desk-layers/index.ts` as of `7352133^`
    (md5 `cf57df8b43b6c70a9c2f5098ca61531a`) with `verify_jwt` ON; the page reads a payload without `etfs` and shows ~9 months.
    → details: `specs/layers-heat-map/LAYERS_HEAT_MAP.md` (section 13)
  - **`desk-options`** (the options-market readings, redesign step 2b, written 2026-12-09; `verify_jwt` ON like `desk-layers`; **v1 DEPLOYED
    2026-12-09**, the record below, and the page never asks while `DESK_OPTIONS_LIVE` is false): the same time-boxed sweep in
    `desk_feed_cache` (`options:y:<SYM>`, `options:idx`, `options:body`), its roster the single dollar-priced stocks `desk-layers` already
    holds (`layers:y:` rows whose profile says EQUITY and USD) plus SPY and QQQ, three Yahoo chain requests a stock (the nearest
    expiry, the one about two weeks out, the one about a month out; a crumb from Yahoo's cookie, kept in module memory) and three
    index charts a day; a chain whose quote date is not the target session is MISSED (it had rolled on), never read as the close;
    it serves the newest body as gzip bytes with `x-options-*` headers and scores nothing. **v2 (DEPLOYED 2026-12-10, below): each ring entry grows from four fields to nine (date, put/call, ATM IV, volume, skew, unusual call and put premium, calls and puts bought at or above the mid), so the options lean's record (`layersOptionsReadAt`, `tools/options-lean-measure.mjs`) can rebuild a past session's Unusual and Skew rows, and a MISSED session keeps the stock's ring whole (v1 trims it to 59, so the record treats a 59-entry ring like a full one: its first ten sessions may have lost their window — Codex P2, PR #395); the page reads a four-field entry as unknown.** **v2 DEPLOYED 2026-12-10** (owner: "Deploy desk-options v2 now" on the offered card, 01:58Z; `verify_jwt` ON as before; Supabase version 1 → 2, 02:00Z; from `main` at `8f9e603`, PR #395's file; before it `list_edge_functions` showed 13 functions and `desk-options` at version 1, unchanged since its deploy; read back byte-identical to `main`'s file, 35,687 bytes, md5 `289451b8a5a7a60fa3250397eccbc729`). Live checks: preflight 200, no key 401, and the page's publishable key 200 in 0.9 s with the session-2026-12-09 body v1 built (40,132 bytes, 561 of 561) — a body already built for the target session is served as it is, so the first nine-field ring entries are the 2026-12-10 sweep's; the rings v1 wrote keep their four-field entries, which the page and the record read as unknown. Rollback = redeploy `supabase/functions/desk-options/index.ts` as of `dc0ac34` (v1, md5 `5dd50b70c5b87583c45d4b523bb0e5ef`) with `verify_jwt` ON. **v1 DEPLOYED 2026-12-09** (owner: "Deploy desk-options now" on the offered card, 14:59Z; `verify_jwt` ON; Supabase version 1; from `main` at `dc0ac34`, PR #391's file; before it `list_edge_functions` showed 12 functions, none named `desk-options`; read back byte-identical to `main`'s file, 34,303 bytes, md5 `5dd50b70c5b87583c45d4b523bb0e5ef`; live checks before any sweep: preflight 200, no key 401, and no keyed request was made during the session on purpose — the target is then the prior session and every chain, having rolled on, would be MISSED). **The first sweep (session 2026-12-09) was driven after the 13:15 PT settle:** nine requests of 4–6 s each gathered 565 names in 72 s and the ninth served the body, 40,132 bytes of gzip, `x-options-asof` 2026-12-09, 561 of 561; a further request served the same bytes in 0.8 s; the function logs held no error or warning. The page's own `layersOptionsDecode` read it: 563 stocks (561 read, 2 MISSED — AES and TECH, whose chains Yahoo quoted for another date), 151 unusual strikes on 45 stocks, a median put/call of 0.79 and a median expected move of 5.3%; ^VIX9D 21.79 and ^VVIX 99.20 at the session, ^SKEW 145.27 as of 2026-12-08 (CBOE posts it a day behind). `DESK_OPTIONS_LIVE` was then turned ON in the page (this record's PR). Rollback = set `DESK_OPTIONS_LIVE` to false (the page stops asking, the write-up says the readings are not connected; no deploy); taking the function out of service means deleting it in the Supabase dashboard (the owner's call), as is deleting its `options:%` rows in `desk_feed_cache`. Guarded by `tools/unit/desk-options.test.mjs` (parsers, readings, a whole sweep against a stubbed Yahoo and
    store, the page's own decode of the body) and S82 / S83.
    → details: `specs/layers-heat-map/LAYERS_HEAT_MAP.md` (sections 3, 4 and 13)
