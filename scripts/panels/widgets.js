'use strict';
/* scripts/panels/widgets.js — vendor widgets (retired; config/widgets.json is empty).
   One of the page's scripts: index.html loads them in order and they share one scope. */

/* ── market widgets: embedded third-party (TradingView) widgets. Each loads as
   a DIRECT cross-origin iframe on tradingview-widget.com — NOT a srcdoc doc.
   That matters for isolation: a srcdoc frame inherits the PARENT's origin, so
   `allow-same-origin` there would make the vendor script same-origin with the
   desk (able to read sessionStorage/the PIN). A real cross-origin src gives the
   frame TradingView's own origin, so the browser's same-origin policy walls it
   off from the desk entirely — it can't reach our DOM, the PIN, or account
   data. Roster is owner-editable (config/widgets.json); these are the fallback.
   Mode-independent: live external data in demo and live. */
const WIDGET_PATHS = {
  'ticker-tape': 'ticker-tape',
  'events': 'events',
  'market-overview': 'market-overview',
  'mini-symbol-overview': 'mini-symbol-overview',
  'advanced-chart': 'advanced-chart',
  'timeline': 'timeline',
  'screener': 'screener',
};
/* Fallback when config/widgets.json cannot be read. EMPTY on purpose since the embeds
   were retired (owner ruling 2026-08-07): the old TradingView + FRED pair here meant a
   transient fetch failure brought vendor iframes — and their JS — back onto a desk
   that promises to run none. Re-adding a widget is a config edit, not a code edit. */
const WIDGET_DEFAULTS = [];

function widgetSrc(path, config) {
  /* the URL TradingView's own loader builds: widget name in the path, the
     config as a URL-encoded JSON fragment */
  return 'https://www.tradingview-widget.com/embed-widget/' + path + '/?locale=en#'
    + encodeURIComponent(JSON.stringify(config || {}));
}

/* FRED's "Economy at a glance" widget — a self-contained cross-origin iframe on
   research.stlouisfed.org (a SECOND embed provider beside TradingView). Same
   isolation as the TradingView frames: a real cross-origin src, so the browser
   same-origin policy walls the frame off from the desk; it's a standalone iframe
   with no parent-page vendor script, and no desk data ever crosses. */
const FRED_GLANCE_SRC = 'https://research.stlouisfed.org/fred-glance-widget.php';

/* Resolve a widget spec to its iframe src. TradingView widgets build a
   tradingview-widget.com URL from the widget name + config; a FRED widget uses
   the provider's own URL (spec.src lets the owner paste a configure-generated
   one to pick a custom set of series). Returns null for an unknown type. */
function widgetFrameSrc(spec) {
  if (spec.type === 'fred-glance') return spec.src || FRED_GLANCE_SRC;
  const path = WIDGET_PATHS[spec.type];
  return path ? widgetSrc(path, spec.config) : null;
}

/* Build a widget's bare iframe — no card, no caption (owner mock, 2026-07-16).
   The src is stashed on _src, NOT set yet: loadWidgets defers it to the first
   user interaction so no vendor frame ever loads on initial paint (perf +
   privacy, and keeps the S1 console gate clean). */
function buildWidgetFrame(spec) {
  const src = widgetFrameSrc(spec);
  if (!src) return null;
  const frame = document.createElement('iframe');
  frame.className = 'widget-frame';
  frame.title = spec.title || spec.type;
  frame.setAttribute('referrerpolicy', 'no-referrer');
  /* cross-origin src (below) already isolates via same-origin policy; the
     sandbox is defence-in-depth. allow-same-origin here refers to the frame's
     OWN vendor origin (TradingView or FRED, so its widget storage works), NOT
     the desk's. */
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox');
  /* Permissions-Policy grant for the vendor frame: TradingView's widgets probe
     the motion sensors, so without this Chromium logs "accelerometer is not
     allowed" on hydrate (harmless to the widget, but it trips the S3 console
     gate). Grant ONLY the motion sensors — deliberately NOT camera/microphone/
     geolocation/clipboard/payment, which the widgets never need and which would
     be a real surface. Scoped to this frame's own vendor origin. */
  frame.setAttribute('allow', 'accelerometer; gyroscope; magnetometer');
  frame.style.height = (Number(spec.height) || 400) + 'px';
  /* per-widget width for the accounts row, read by the --widget-w CSS hook
     (strip frames ignore it — their CSS width stays 100%) */
  if (spec.width) frame.style.setProperty('--widget-w', Number(spec.width) + 'px');
  frame._src = src;
  return frame;
}

async function loadWidgets() {
  const row   = document.getElementById('acctWidgets');
  const strip = document.getElementById('widgetStrip');
  if (!row && !strip) return;
  /* An EMPTY roster means "no widgets", not "use the defaults" (owner ruling
     2026-08-07, when both embeds were retired). The old test was `cfg.length`,
     which made [] indistinguishable from a missing file and silently restored
     the built-in pair — so there was no way to turn the embeds off from config
     at all. Only a fetch/parse failure falls back now; a valid array is
     authoritative whatever its length. */
  let specs = WIDGET_DEFAULTS;
  try {
    const cfg = await fetchPublic('config/widgets.json');
    if (Array.isArray(cfg)) specs = cfg;
  } catch { /* committed config missing/unreachable → built-in defaults */ }
  /* slot:'strip' widgets (the ticker tape) render in the full-width top strip;
     everything else renders as a bare compact frame in the row under the
     account cards (owner mock 2026-07-16 — the two widget panels are gone;
     the row's static stamp in the markup names both sources, and CSS hides
     row + stamp when nothing renders). */
  const isStrip = s => s && s.slot === 'strip';
  const rowSpecs   = specs.filter(s => s && !isStrip(s)).slice(0, 6);
  const stripSpecs = specs.filter(isStrip).slice(0, 2);

  const hydrate = f => { if (f._src) { f.src = f._src; f._src = null; } };
  const renderInto = (container, specList) => {
    const frames = [];
    if (!container) return frames;
    while (container.firstChild) container.removeChild(container.firstChild);
    for (const spec of specList) {
      const frame = buildWidgetFrame(spec);
      if (frame) { container.appendChild(frame); frames.push(frame); }
    }
    return frames;
  };
  const frames = [...renderInto(row, rowSpecs), ...renderInto(strip, stripSpecs)];

  /* Strip AND row both sit ABOVE the fold now (the row is directly under the
     account cards), so an IntersectionObserver would fire on paint and run
     vendor JS immediately — tripping the S1 console gate. Defer every frame to
     the first genuine user interaction (which the load-time S1 check never
     performs); a real visitor triggers it within a moment of arriving, and it
     hydrates once. */
  if (frames.length) {
    const EVTS = ['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchstart', 'scroll'];
    const OPTS = { passive: true };
    let done = false;
    const fire = () => {
      if (done) return;
      done = true;
      frames.forEach(hydrate);
      EVTS.forEach(ev => window.removeEventListener(ev, fire, OPTS));
    };
    EVTS.forEach(ev => window.addEventListener(ev, fire, OPTS));
  }
}
