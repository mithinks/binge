// Adds outside data to catalog.json (run after tools/build-catalog.mjs, or on its own to refresh):
//   • IMDb rating + vote count  — IMDb's free ratings file (datasets.imdbws.com), no key needed
//   • US streaming services     — TMDB "where to watch" (data from JustWatch), needs a TMDB key
//   • Rotten Tomatoes score     — MDBList (RT has no public API), needs an MDBList key; optional
//
//   TMDB_TOKEN=… MDBLIST_KEY=… node tools/enrich-catalog.mjs
//   (behind a proxy on Node 22+: add NODE_USE_ENV_PROXY=1)
//
// Results are cached in tools/cache/ so re-runs only fetch what's missing or stale. MDBList's free
// tier allows a limited number of requests per day; when it runs out, the script saves what it has,
// and the next run continues where it stopped (most popular shows first).
//
// Terms: IMDb's file and TMDB's free API are for non-commercial use. Before Showdown earns money
// (ads, paid app, subscriptions…), get commercial licenses. TMDB and JustWatch must be credited in the app.

import fs from "node:fs";
import zlib from "node:zlib";
import readline from "node:readline";
import { Readable } from "node:stream";

const ROOT = new URL("../", import.meta.url);
const CATALOG = new URL("catalog.json", ROOT);
const CACHE_DIR = new URL("tools/cache/", ROOT);
fs.mkdirSync(CACHE_DIR, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DAY = 864e5;

const readCache = (name) => { try { return JSON.parse(fs.readFileSync(new URL(name, CACHE_DIR))); } catch { return {}; } };
const writeCache = (name, data) => fs.writeFileSync(new URL(name, CACHE_DIR), JSON.stringify(data));

async function getJSON(url, headers = {}, { tries = 5 } = {}) {
  for (let i = 0; i < tries; i++) {
    let res;
    try { res = await fetch(url, { headers }); } catch (e) { if (i === tries - 1) throw e; await sleep(1500 * (i + 1)); continue; }
    if (res.status === 404) return null;
    if (res.status === 429) { await sleep(3000 * (i + 1)); continue; }
    if (!res.ok) { const t = await res.text(); const err = new Error(`${res.status} ${url}: ${t.slice(0, 200)}`); err.status = res.status; throw err; }
    return res.json();
  }
  throw new Error(`gave up on ${url}`);
}

// run fn over items with a small concurrency limit
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
}

// ── streaming service names → the names Showdown uses
const SUFFIXES = [/ Amazon Channel$/i, / Apple TV Channel$/i, / Roku Premium Channel$/i, / with Ads$/i, / Basic$/i, / Standard with Ads$/i];
const PROVIDER_MAP = {
  "Netflix": "Netflix", "Netflix basic": "Netflix", "Hulu": "Hulu", "Disney Plus": "Disney+", "Disney+": "Disney+",
  "Max": "HBO Max", "HBO Max": "HBO Max", "HBO": "HBO Max",
  "Amazon Prime Video": "Prime Video", "Prime Video": "Prime Video", "Amazon Video": null, "Freevee": "Prime Video",
  "Apple TV Plus": "Apple TV", "Apple TV+": "Apple TV", "Apple TV": null,
  "Peacock": "Peacock", "Peacock Premium": "Peacock", "Peacock Premium Plus": "Peacock",
  "Paramount Plus": "Paramount+", "Paramount+": "Paramount+", "Paramount Plus Premium": "Paramount+", "Paramount+ with Showtime": "Paramount+", "Showtime": "Paramount+",
  "AMC+": "AMC+", "AMC Plus": "AMC+", "Starz": "Starz", "MGM Plus": "MGM+", "MGM+": "MGM+", "BritBox": "BritBox", "Acorn TV": "Acorn TV",
  "Crunchyroll": "Crunchyroll", "Tubi TV": "Tubi", "Tubi": "Tubi", "Pluto TV": "Pluto TV", "The Roku Channel": "Roku Channel",
  "fuboTV": null, "Philo": null, "Sling TV": null, "YouTube TV": null, "DIRECTV": null, "Spectrum On Demand": null, // live-TV bundles
};
function normalizeProvider(name) {
  let n = name.trim();
  for (const re of SUFFIXES) n = n.replace(re, "");
  if (n in PROVIDER_MAP) return PROVIDER_MAP[n];
  if (name in PROVIDER_MAP) return PROVIDER_MAP[name];
  return n;
}

// ──────────────────────────────────────────────────────────────
const file = JSON.parse(fs.readFileSync(CATALOG));
const F = file.fields;
const ix = Object.fromEntries(F.map((k, i) => [k, i]));
const ids = new Set(file.shows.map((r) => r[ix.id]));
console.log(`catalog: ${file.shows.length} shows`);

// 1. IMDb ids from TVmaze's index (cached for 30 days)
const imdbIds = readCache("imdb-ids.json");
if (!imdbIds._at || Date.now() - imdbIds._at > 30 * DAY || file.shows.some((r) => !(r[ix.id] in imdbIds))) {
  console.log("reading TVmaze index for IMDb ids…");
  for (let page = 0; ; page++) {
    const rows = await getJSON(`https://api.tvmaze.com/shows?page=${page}`);
    if (!rows) break;
    for (const t of rows) if (ids.has(t.id)) imdbIds[t.id] = t.externals?.imdb || null;
    if (page % 50 === 0) console.log(`  index page ${page}`);
    await sleep(500);
  }
  imdbIds._at = Date.now();
  writeCache("imdb-ids.json", imdbIds);
}
const withImdb = file.shows.filter((r) => imdbIds[r[ix.id]]).length;
console.log(`IMDb ids: ${withImdb}/${file.shows.length}`);

// 2. IMDb ratings (fresh download each run, ~9 MB)
console.log("downloading IMDb ratings…");
const wanted = new Set(Object.values(imdbIds).filter((v) => typeof v === "string"));
const imdb = new Map();
{
  const res = await fetch("https://datasets.imdbws.com/title.ratings.tsv.gz");
  if (!res.ok) throw new Error(`IMDb ratings: ${res.status}`);
  const lines = readline.createInterface({ input: Readable.fromWeb(res.body).pipe(zlib.createGunzip()) });
  for await (const line of lines) {
    const t = line.indexOf("\t");
    const id = line.slice(0, t);
    if (!wanted.has(id)) continue;
    const [, rating, votes] = line.split("\t");
    imdb.set(id, { rating: +rating, votes: +votes });
  }
}
console.log(`IMDb ratings found: ${imdb.size}`);

// 3. US streaming services from TMDB (cached for 7 days)
// TMDB_TOKEN can be the long "API Read Access Token" (sent as a header) or the short v3 "API Key" (sent as ?api_key=)
const TMDB_KEY = process.env.TMDB_TOKEN || "";
const TMDB_IS_V3 = /^[0-9a-f]{32}$/i.test(TMDB_KEY);
const TMDB_HEADERS = TMDB_KEY && !TMDB_IS_V3 ? { Authorization: `Bearer ${TMDB_KEY}` } : {};
const tmdbUrl = (path) => `https://api.themoviedb.org/3${path}${TMDB_IS_V3 ? `${path.includes("?") ? "&" : "?"}api_key=${TMDB_KEY}` : ""}`;
const tmdb = readCache("tmdb.json");
const needTmdb = file.shows.filter((r) => { const im = imdbIds[r[ix.id]]; const c = tmdb[r[ix.id]]; return im && (!c || Date.now() - c.at > 7 * DAY); });
console.log(`TMDB: ${needTmdb.length} shows to look up`);
let tmdbOk = true, done = 0;
await pool(needTmdb, 6, async (r) => {
  if (!tmdbOk) return;
  const id = r[ix.id], im = imdbIds[id];
  try {
    const found = await getJSON(tmdbUrl(`/find/${im}?external_source=imdb_id`), TMDB_HEADERS);
    const tv = found?.tv_results?.[0];
    let providers = [];
    if (tv) {
      const wp = await getJSON(tmdbUrl(`/tv/${tv.id}/watch/providers`), TMDB_HEADERS);
      const us = wp?.results?.US || {};
      const list = [...(us.flatrate || []), ...(us.free || []), ...(us.ads || [])].sort((a, b) => (a.display_priority ?? 99) - (b.display_priority ?? 99));
      providers = [...new Set(list.map((p) => normalizeProvider(p.provider_name)).filter(Boolean))];
    }
    tmdb[id] = { at: Date.now(), tmdbId: tv?.id || null, providers };
  } catch (e) {
    if (e.status === 401) { tmdbOk = false; console.warn("TMDB key missing or invalid; skipping streaming services"); return; }
    console.warn(`  TMDB ${r[ix.name]}: ${e.message}`);
  }
  if (++done % 250 === 0) { console.log(`  TMDB ${done}/${needTmdb.length}`); writeCache("tmdb.json", tmdb); }
  await sleep(60);
});
writeCache("tmdb.json", tmdb);

// 4. Rotten Tomatoes from MDBList (cached for 30 days; stops politely at the daily limit)
// MDBList takes its API key as ?apikey=… (its Authorization header is for login tokens)
const MDB_QS = process.env.MDBLIST_KEY ? `?apikey=${encodeURIComponent(process.env.MDBLIST_KEY)}` : "";
const rt = readCache("rt.json");
const needRt = file.shows.filter((r) => { const im = imdbIds[r[ix.id]]; const c = rt[r[ix.id]]; return im && (!c || Date.now() - c.at > 30 * DAY); }); // catalog is already most-popular-first
console.log(`Rotten Tomatoes (MDBList): ${needRt.length} shows to look up`);
let rtOk = true; done = 0;
for (const r of needRt) {
  if (!rtOk) break;
  const id = r[ix.id];
  try {
    const d = await getJSON(`https://api.mdblist.com/imdb/show/${imdbIds[id]}${MDB_QS}`, {}, { tries: 2 });
    const ratings = d?.ratings || [];
    const tomato = ratings.find((x) => x.source === "tomatoes");
    rt[id] = { at: Date.now(), rt: tomato?.value ?? null };
  } catch (e) {
    if (e.status === 401 || e.status === 403) { rtOk = false; console.warn(`MDBList stopped (${e.status}): key missing/invalid or daily limit reached. Run again later to continue.`); break; }
    if (e.status === 429) { rtOk = false; console.warn("MDBList daily limit reached. Run again tomorrow to continue."); break; }
    console.warn(`  MDBList ${r[ix.name]}: ${e.message}`);
  }
  if (++done % 100 === 0) { console.log(`  MDBList ${done}/${needRt.length}`); writeCache("rt.json", rt); }
  await sleep(250);
}
writeCache("rt.json", rt);

// 5. write the catalog with the new fields
const NEW = ["imdbId", "imdb", "imdbVotes", "rt", "providers"];
const fields = [...F.filter((k) => !NEW.includes(k)), ...NEW];
const base = F.filter((k) => !NEW.includes(k));
file.shows = file.shows.map((row) => {
  const id = row[ix.id], im = imdbIds[id] || null, rating = im ? imdb.get(im) : null;
  return [...base.map((k) => row[ix[k]]), im, rating?.rating ?? 0, rating?.votes ?? 0, rt[id]?.rt ?? null, tmdb[id]?.providers ?? []];
});
file.fields = fields;
file.enriched = new Date().toISOString().slice(0, 10);
file.sources = "TVmaze (CC BY-SA); IMDb ratings (non-commercial); streaming data from JustWatch via TMDB; Rotten Tomatoes via MDBList";
fs.writeFileSync(CATALOG, JSON.stringify(file));
const count = (k) => file.shows.filter((r) => { const v = r[fields.indexOf(k)]; return Array.isArray(v) ? v.length : v; }).length;
console.log(`wrote catalog.json: IMDb ${count("imdb")}, Rotten Tomatoes ${count("rt")}, streaming ${count("providers")} of ${file.shows.length} shows (${(fs.statSync(CATALOG).size / 1024).toFixed(0)} KB)`);
