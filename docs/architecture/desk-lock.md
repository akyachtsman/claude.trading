# The desk lock

Moved verbatim from `CLAUDE.md` on 2026-12-13 (the one-layout move, claude.directives #529). Routed from `.main/ARCHITECTURE.md`.

## Map summary

- **The desk lock** (owner 2026-11-15: "the pin we're using to access my accounts will be used to lock the entire dashboard", "a small button,
  on or off, red or green", "time out after an hour", "the entire app dashboard, no matter what the access gets blocked") — a LIVE page runs
  and shows NOTHING but the masthead and the lock screen (`#deskLockScreen`, its PIN field `#deskUnlockInput`) until `desk_login` accepts the
  PIN; `#deskLockBtn` in the masthead is red `Locked` / green `Unlocked` (status tokens, not P&L). Unlocking keeps the PIN and its time
  (`sessionStorage 'desk_pin'`, `'desk_pin_at'`, `deskPinKeep`) and reloads; the desk locks itself `DESK_UNLOCK_MS` (1 hour) after unlocking
  (`deskLockArm`, re-checked each minute and on a tab's return); the button, the accounts' Lock and the hour all go through `deskLockNow`
  (forget + reload). A feed that refuses the tab's PIN (401: it was changed elsewhere) does the same with the reason on the
  lock screen (`deskPinRefused`, `deskLockWhy`): a poll that kept sending it would spend a counted miss each time and lock
  the desk for everyone. `?demo=1` is never locked (made-up data; the tests run on it). The SERVER side is the PIN on every private RPC and
  `desk_026`'s lockout; the public feed functions stay anon-callable.
