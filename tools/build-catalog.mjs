// Builds catalog.json: the shows Discover lists before anyone searches.
//
//   NODE_USE_ENV_PROXY=1 node tools/build-catalog.mjs        (proxy flag only needed behind a proxy)
//
// Downloads TVmaze's full show index (free, no key), keeps the popular ones
// (TVmaze "weight" >= MIN_WEIGHT, with a poster, not news/talk/sports), then
// looks up each one's seasons so the "limited vs multi-season" filter works.
// TVmaze allows ~20 requests per 10 seconds, so a full build takes ~30 minutes.
// Show info from TVmaze (https://www.tvmaze.com), CC BY-SA.

import fs from "node:fs";
import { normalizePlatform } from "../catalog.js";
import { STARTER_SHOWS } from "../config.js";

const MIN_WEIGHT = 93;
const SKIP_TYPES = new Set(["News", "Talk Show", "Sports", "Award Show"]);
const API = "https://api.tvmaze.com";
const IMG_PREFIX = "https://static.tvmaze.com/uploads/images/";
const OUT = new URL("../catalog.json", import.meta.url);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(path) {
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const res = await fetch(API + path);
      if (res.status === 404) return null;
      if (res.status === 429) { await sleep(4000); continue; }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      if (attempt === 5) throw e;
      await sleep(2000 * (attempt + 1));
    }
  }
}

// 1. full index
const all = [];
for (let page = 0; ; page++) {
  const rows = await get(`/shows?page=${page}`);
  if (!rows) break;
  all.push(...rows);
  if (page % 50 === 0) console.log(`index page ${page}: ${all.length} shows`);
  await sleep(500);
}
const picked = all.filter((t) => (t.weight || 0) >= MIN_WEIGHT && t.image?.medium && !SKIP_TYPES.has(t.type));
console.log(`index: ${all.length} shows, keeping ${picked.length}`);

// platform overrides from config.js (e.g. The Bear → Hulu)
const overrides = new Map(STARTER_SHOWS.filter((s) => s.platform).map((s) => [s.q.toLowerCase(), s.platform]));

// 2. seasons for each kept show
const today = new Date().toISOString().slice(0, 10);
const rows = [];
let n = 0;
for (const t of picked) {
  const seasons = (await get(`/shows/${t.id}/seasons`)) || [];
  const aired = seasons.filter((s) => s.number > 0 && s.premiereDate && s.premiereDate <= today).length;
  const status = t.status === "Ended" ? "finished" : t.status === "In Development" ? "upcoming" : "airing";
  const img = t.image.medium.startsWith(IMG_PREFIX) ? t.image.medium.slice(IMG_PREFIX.length) : t.image.medium;
  rows.push([
    t.id, t.name, t.premiered ? +t.premiered.slice(0, 4) : 0, t.ended ? +t.ended.slice(0, 4) : 0,
    t.genres?.length ? t.genres : t.type && t.type !== "Scripted" ? [t.type] : [],
    overrides.get(t.name.toLowerCase()) || normalizePlatform(t.webChannel?.name || t.network?.name) || "",
    t.averageRuntime || t.runtime || 0, Math.max(aired, 1), status, img, t.rating?.average || 0, t.weight || 0,
  ]);
  if (++n % 250 === 0) console.log(`seasons: ${n}/${picked.length}`);
  await sleep(520);
}

rows.sort((a, b) => b[11] - a[11] || b[10] - a[10]);
const file = {
  built: today,
  source: "TVmaze (https://www.tvmaze.com), CC BY-SA",
  imgPrefix: IMG_PREFIX,
  fields: ["id", "name", "year", "endYear", "genres", "platform", "runtime", "seasons", "status", "img", "rating", "weight"],
  shows: rows,
};
fs.writeFileSync(OUT, JSON.stringify(file));
console.log(`wrote catalog.json: ${rows.length} shows, ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB`);
