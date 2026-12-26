#!/usr/bin/env node
/* THE BUILD (.main/PROJECT.md -> Build; owner 2026-12-25: each deploy sets the page's version token by itself).

   Every stylesheet and script in index.html carries one `?v=` token. A browser keeps a file until its address changes,
   so the token has to change whenever a file does. It used to be changed by hand in every pull request, and a forgotten
   one left visitors on old files. The deploy (pages-deploy.yml) and the pull-request suite (qa.yml) now run this file,
   which writes the commit being published into every reference: one token a deploy, never one by hand.

     node tools/stamp-version.mjs            token = the first 10 characters of $GITHUB_SHA
     node tools/stamp-version.mjs <token>    a token of your own ([0-9a-z]+)

   It rewrites index.html in the CHECKOUT it runs in and is never committed (.main/HOSTING.md: no built output in the
   repository). What is committed keeps a token of its own, which a local run and a branch-source deploy serve as is. */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REF = /\?v=([0-9a-z]+)(?=")/g;

/* Pure: the page text with every reference re-stamped. Refuses a page whose references disagree or carry none, so a
   half-stamped page is never published. */
export function stamp(html, token) {
  if (!/^[0-9a-z]+$/.test(String(token))) throw new Error(`the token must be [0-9a-z]+, got "${token}"`);
  const found = [...html.matchAll(REF)].map((m) => m[1]);
  if (!found.length) throw new Error('index.html carries no ?v= reference: nothing to stamp');
  const was = [...new Set(found)];
  if (was.length !== 1) throw new Error(`index.html carries ${was.length} different tokens (${was.join(', ')}): they must be one`);
  const all = (html.match(/\?v=/g) || []).length;
  if (all !== found.length) throw new Error(`${all - found.length} of ${all} ?v= references are not of the form ?v=<token>": they would keep the old token`);
  return { html: html.replace(REF, `?v=${token}`), count: found.length, was: was[0] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const token = process.argv[2] || (process.env.GITHUB_SHA || '').slice(0, 10);
  if (!token) { console.error('stamp-version: no token. Pass one, or run where GITHUB_SHA is set (CI).'); process.exit(1); }
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.html');
  try {
    const out = stamp(readFileSync(file, 'utf8'), token);
    writeFileSync(file, out.html);
    console.log(`stamp-version: ${out.count} references in index.html, ${out.was} -> ${token}`);
  } catch (e) { console.error(`stamp-version: ${e.message}`); process.exit(1); }
}
