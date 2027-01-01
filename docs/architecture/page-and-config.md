# Page shell and config (`index.html`, `scripts/config.js`, the script layers)

Moved verbatim from `CLAUDE.md` on 2026-12-13 (the one-layout move, claude.directives #529). Routed from `.main/ARCHITECTURE.md`.

## Map summary

- `index.html` — markup only (one `<main>` landmark) + the IBM Plex font link, 4
  stylesheet links in this order — `tokens.css`, the house `components.css`,
  `legacy.css`, `layout.css` — and the script tags in layer order: the rules files (`config.js`, `data.js`, `layers.js`, `sim.js`), then every file of `scripts/core/`, `scripts/panels/` and `scripts/shell/`, `shell/boot.js` last; all render-blocking assets share
  ONE `?v=` cache-bust token (bump them together on every asset change).
- `scripts/config.js` — account roster (`DESK_ACCOUNTS`) + backend endpoints
  (`DESK_DB`). **Empty `DESK_DB.url` ⇒ the whole site runs in DEMO mode.**
  Current state: **LIVE** on the dedicated Supabase project ("trading
  dashboard", `kwugzhyfjevzwgplhtsd`, wired in PR #19) — RLS tables +
  SECURITY DEFINER PIN RPCs + the edge-function data layer below.
  Demo remains reachable via `?demo=1`.
- `scripts/core/`, `scripts/panels/`, `scripts/shell/` — all rendering + interactions (accounts, news, ask-the-desk, Markets
  window, charts workbench, watchlists, PIN lock/unlock flow, the feed poller), split out of the former
  `scripts/app.js` on 2026-12-25 with every statement moved whole. They are plain scripts sharing one scope:
  which file holds what is in `.main/ARCHITECTURE.md`, and `tools/unit/page-scripts.test.mjs` holds the layout
  (each file loaded once, layer order, one `?v=` token, a 100 KB budget a file, no name declared twice). By topic:

## The pressed look and the busy look (2026-12-30)

The rule is the shared one (design.md → "Every press answers at once"); this is how the page does it.

- **Pressed:** one CSS rule in `styles/legacy.css` ("pressed and busy") for every button, link, summary, sortable heading and clickable tile:
  an inner shadow and a tint, never transitioned, no change of size. The colours are `--color-press` / `--color-press-tint`; `.area-charts` and
  `.ly-scope` set light ones. A shadow only: `transform`,
  `translate`, `scale` and `filter` move the press area and can lose the press (design.md section 4).
- **Busy:** `deskBusy(button, label, held)` in `scripts/core/busy.js` is the FIRST step of a handler whose act waits; the function it returns
  gives the button back (label, name, `disabled`, focus). `held` = the fields and the Cancel that wait with it. A repaint may replace the
  button meanwhile: giving back a detached one does nothing.
- **Not a button, or a button that must stay live:** a moved watchlist tile is `aria-busy` and `#wlNote` holds "Saving…"; the rail names that
  chart the symbol being fetched are `aria-busy` but not `disabled` (`wbMarkPending`: they still take a double-click, arrows, Delete), and the
  Load button is busy only while its box names that symbol (`wbPaintPending`), so another ticker can be sent at once; a news search is a line
  on top of the list (`searchNews`, `paintNewsSearch`).
- **Errors:** beside the control, `role="alert"`, `--color-danger`, by `deskErr(line, words, near)`, which also brings the line onto
  the screen (a long dialog or list scrolls), unless the owner has scrolled away from `near`, the control that was pressed. A refused move or split of a list is said in that list's band (`wlFail`),
  because the panel's header can be off the screen. **Refresh now** has no single reason to give: each panel's
  own lamp turns Stale beside its data, and the button comes back.
- **Nothing jumps:** Safari does not hold the view when something above it changes height, so a panel that empties itself to be drawn again
  keeps its height meanwhile (`renderAsk`: `min-height` until the conversation is back). S102 runs with `overflow-anchor: none` to see it anywhere.
- **Two things out at once:** an answer never closes, frees or fails what a newer press started (`wlEditGen`, `sysPromptGen`, `newsSearchSeq`,
  `wbLoadGen`; S105).
- **A success that is followed by a reload or a second read keeps the button busy** (both Unlock buttons, Lock) until the new page or panel is there.
- **No answer comes:** every request has a time limit, in ONE place: `deskWithin` in `scripts/data.js`, round every backend call (`deskCall`) and
  every file read (`fetchPublic`), answer body included. It is ONE limit for the whole app, 30 s (`DESK_WAIT.usual`), and
  longer only for slow work: 400 s for a question to Ask, an AI run the server gives 350 s. Never one a button. Past it the call rejects with `noAnswer` and `late` (the promise of the answer);
  the request is not aborted, because the server may be doing the work.
  - **What the line says:** `deskWhy(error, otherwise, noAnswerWords)`. A read says "No answer came"; a write says that it may have gone through and what
    pressing again does, and the roster panel or the trades are read again at once.
  - **The answer that comes after that:** a panel's read is made again through the table `DESK_LATE` (`scripts/shell/poller.js`), and a read's late answer is handed
    to that read (`deskKept`), so a slow server is not asked twice, and one older than what is shown is left alone (`deskNewest`); an act with something of its own to put right uses `deskLate(out, line, done, land)` (`core/busy.js`): the editor, the schedule and the system
    prompt fill in, a looked-up symbol is charted, an Ask answer goes under its own question, a late yes unlocks if nothing has been pressed since, and a
    passphrase changed after all is the one this tab then holds.
  - **Pressed again:** a write whose answer was lost (`lost`: no answer, or a dropped connection) is remembered, and the same act pressed again looks first:
    done already, it says "Done" (`deskErr(…, done)`) and does nothing. Roster: `wlUnsure`, by the `key` and `done(lists)` each act hands `wlMutate`; a move or a
    split counts as the same act only until the panel has shown it, a Delete or Remove then only
    in the window it was pressed in. Editor: `wlEditSend`, which knows a conflict with his own first save. Trades: `simRepeat` (Close,
    Remove). Ask: `askLost`, read from the saved conversation; with none there yet it may still be running (`ASK_RUN`), so that press only looks and the next one asks again. Passphrase: `pinChangeSent`. A new write needs the same.
  - **Refresh now** then has a line of its own beside it (`refreshNowOwed`), which goes when the answers come.
  - **A press id:** Open trade and a part sale send an id of their own (`simPressId`): the same act pressed again after a lost answer carries the same id, and
    the database answers "done" without doing it again (`desk_031`). The schedule and the system prompt send what they read; a refusal that shows this window's own lost save is taken as done.
  - **No limit:** Lock, and an accepted Unlock, end in a reload of the page: there is no request of ours to time.

## A screen left open (2026-12-31)

The rule is the shared one (design.md → "A screen left open"); this is how the page does it, in ONE place: `scripts/core/live.js`.

- **Joining:** a panel or window that shows stored data calls `liveJoin({ data, area, read, now, show, open, held })` once, at the end of its
  file; the head of `live.js` says what each is. Joined: `trades` (`sim-trades.js`: the list and the open trade window), `accounts` (`shell/boot.js`: Accounts, the
  charts' POSITIONS column, the real side of Trades, the News panel's held names), `watchlists` (`watchlists.js`: the strip and the ROSTER column), `prices`
  (`symbol-detail.js`, only while its window is open), `chat` and `model` (`ask.js`). The price feeds keep `shell/poller.js`.
- **When:** every minute, and at once when the tab, the page or the connection comes back. `liveDue(['trades'])` reads one kind at once.
  A failed read is tried again after 5, 15, 30, then 60 seconds, and says nothing.
- **Access first:** each round asks `liveFirst` (`shell/boot.js`) before any screen: `desk_get_watchlists_pin`, the one PIN door that takes any desk PIN.
  Refused, the desk locks and nothing else is asked, so a changed PIN costs this check one counted miss a tab, however many rounds start while that question is out. No answer = no round.
- **What holds an update back:** a press held or waiting in that area, something typed there and not sent, a drag, any dialog that is not a plain
  view (`openModal(back, { view: true })`), a trade window with an unanswered sale. It is drawn as soon as that is over.
- **What drops an answer:** `now()` differs after the read (the person's own request got there first), a press or a key in the area meanwhile. It is read again.
- **Nothing jumps:** an answer that says what is on the screen already draws nothing again, only its age is told (Accounts, the symbol window). `liveKeepFocus` puts the focus back on the control of the same name; `liveStill` holds the page where the browser does not (Safari).
  A repaint keeps open tables, sort orders and scroll (`accountsAsLeft`, `askHistoryShow`).
- **An older window never undoes a newer save:** the schedule, the system prompt and a part sale send what the window read; the database compares under a lock and
  refuses with `changed` (`desk_031`). The watchlists do it with their version (`desk_014`).
