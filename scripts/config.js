'use strict';
/* ── config.js — the desk's roster + backend endpoints ───────────────────────
   Adding/renaming an account is a change HERE only (FR-A4). `seed/drift/vol`
   feed the demo generator; they are ignored in live mode. Series slot = key
   (maps to --color-series-<key>; ordering is CVD-validated, do not reorder). */

const DESK_ACCOUNTS = [
  { key: 1, label: 'Account A', code: 'U***1111', seed: 101, drift: 0.0004, vol: 0.016 },
  { key: 2, label: 'Account B', code: 'U***2222', seed: 303, drift: 0.0003, vol: 0.010 },
];

/* Supabase project URL + publishable key — public by design; RLS + PIN RPCs
   are the enforcement boundary (data.md). Empty ⇒ DEMO mode. This is the
   desk's DEDICATED project ("trading dashboard", owner-created 2026-07-10);
   per learnings.jsonl, desk objects never live in any other project. */
const DESK_DB = {
  url: 'https://kwugzhyfjevzwgplhtsd.supabase.co',
  anonKey: 'sb_publishable_5SCxDQzd0D7aEbbgG3C_3w_4cvGNP0E',
};
/* The Layers Heat Map's live feed (desk-layers). ON since 2026-11-14 (step 3 of specs/layers-heat-map/LAYERS_HEAT_MAP.md
   section 13): the owner approved the deploy ("Deploy it now", ruling H) and the first daily sweep was checked. Set it
   back to false to take the panel out of live with no deploy: the panel then stays hidden and the page never calls
   the function. */
const DESK_LAYERS_LIVE = true;
/* The Strategies Chart's options-market feed (desk-options; redesign step 2b, ruling L). OFF: the function is written
   and unit-tested but NOT deployed — its deploy needs the owner's OK (ruling H). While false the page never calls it and
   a stock's write-up says the options readings are not connected; set it true once the deploy and the first day's
   sweep are checked. Setting it back to false takes the readings out of live with no deploy. */
const DESK_OPTIONS_LIVE = false;
/* Simulated trades (owner 2026-11-15): the panel beside the Strategies Chart. Demo draws made-up trades; live waits for
   its table (`desk_sim_trades`, migration desk_028, APPLIED 2026-11-15 with the owner's "ok") and the PIN RPCs. ON since
   then; set it back to false to take the panel out of live with no deploy (a live desk then never shows it or calls its RPCs). */
const DESK_SIM_LIVE = true;
