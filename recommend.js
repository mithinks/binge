// "We think you'd like…" — picks shows you haven't logged, based on:
//   1. your taste: which genres, platforms, episode lengths, eras and formats
//      you rate above or below your own average
//   2. friends: shows they rated highly, counted more for friends whose
//      ratings line up with yours
//   3. quality: TVmaze rating/popularity and Showdown's overall score
// Everything runs on the device; nothing new is stored on the server.

export const MIN_RATED = 3; // ratings needed before recommendations appear

const lengthBucket = (m) => (!m ? "" : m <= 25 ? "short" : m <= 40 ? "half" : m <= 65 ? "hour" : "long");
const decade = (y) => (y ? Math.floor(y / 10) * 10 : 0);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// add a weighted vote to a "feature → affinity" table
function vote(table, key, w) {
  if (!key) return;
  const t = table.get(key) || { sum: 0, n: 0 };
  t.sum += w;
  t.n += 1;
  table.set(key, t);
}
// average vote, shrunk toward 0 when there's little evidence
const affinity = (table, key) => {
  const t = key && table.get(key);
  return t ? t.sum / (t.n + 2) : 0;
};

/**
 * @param {object} o
 * @param {Iterable} o.shows       all known shows
 * @param {Map}      o.myLogs      showId → my log
 * @param {Array}    o.friendLogs  logs by friends (any status)
 * @param {Function} o.friendMatch userId → 0..1 taste similarity (or null)
 * @param {Function} o.globalAvg   showId → everyone's average (or null)
 * @param {Function} o.scoreOf     log → score
 * @param {Function} o.nameOf      userId → display name
 * @param {Set}      o.hidden      showIds dismissed with "Not for me"
 * @param {number}   [o.limit]
 * @returns {{ ready: boolean, rated: number, picks: Array<{ show, score, reasons: string[] }> }}
 */
export function recommend({ shows, myLogs, friendLogs, friendMatch, globalAvg, scoreOf, nameOf, hidden, limit = 60 }) {
  const showById = new Map();
  for (const s of shows) showById.set(s.id, s);

  // ── 1. taste profile
  const mine = [...myLogs.values()].map((l) => ({ l, score: l.score ?? scoreOf(l), show: showById.get(l.showId) })).filter((x) => x.show);
  const rated = mine.filter((x) => x.score != null);
  if (rated.length < MIN_RATED) return { ready: false, rated: rated.length, picks: [], scores: new Map() };
  const mean = rated.reduce((a, x) => a + x.score, 0) / rated.length;

  const genre = new Map(), platform = new Map(), length = new Map(), era = new Map(), format = new Map();
  for (const { l, score, show } of mine) {
    // rated: how much above/below your own average (plus a nudge for loved/hated in absolute terms);
    // unrated but watched: a small positive signal; want-to-watch: smaller; dropped: negative
    const w = score != null ? 0.65 * (score - mean) + 0.35 * ((score - 3) / 2)
      : l.status === "dropped" ? -0.6 : l.status === "want" ? 0.1 : 0.25;
    for (const g of show.genres || []) vote(genre, g, w);
    for (const p of show.platforms?.length ? show.platforms : [show.platform]) vote(platform, p, w);
    vote(length, lengthBucket(show.runtime), w);
    vote(era, decade(show.year), w);
    vote(format, show.format, w);
  }

  // shows you loved, for "Because you loved …"
  const loved = rated.filter((x) => x.score >= Math.max(4, mean)).sort((a, b) => b.score - a.score);

  // ── 2. friends' opinions per show
  const friendVotes = new Map(); // showId → [{ userId, score, match }]
  for (const l of friendLogs) {
    const sc = l.score ?? scoreOf(l);
    if (sc == null) continue;
    const match = friendMatch(l.userId) ?? 0.6;
    (friendVotes.get(l.showId) || friendVotes.set(l.showId, []).get(l.showId)).push({ userId: l.userId, score: sc, match });
  }

  // ── 3. score every show you haven't logged
  const out = [];
  for (const s of showById.values()) {
    if (myLogs.has(s.id) || hidden.has(s.id) || s.status === "upcoming") continue;
    const gs = s.genres || [];
    const genreFit = gs.length ? gs.reduce((a, g) => a + affinity(genre, g), 0) / gs.length : 0;
    const plats = s.platforms?.length ? s.platforms : [s.platform];
    const content = 1.4 * genreFit
      + 0.35 * Math.max(...plats.map((p) => affinity(platform, p)))
      + 0.25 * affinity(length, lengthBucket(s.runtime))
      + 0.15 * affinity(era, decade(s.year))
      + 0.25 * affinity(format, s.format);

    const quality = 0.3 * clamp(((s.rating || 6.8) - 7.2) / 1.5, -1, 1) + 0.2 * clamp(((s.weight || 85) - 95) / 5, -1, 1);

    const votes = friendVotes.get(s.id) || [];
    const friendSignal = votes.length ? Math.tanh(votes.reduce((a, v) => a + v.match * ((v.score - 3) / 2), 0)) : 0;
    const g = globalAvg(s.id);
    const everyone = g != null ? 0.25 * ((g - 3.5) / 1.5) : 0;

    const score = content + quality + 0.9 * friendSignal + everyone;

    // reasons, strongest first
    const reasons = [];
    const fan = votes.filter((v) => v.score >= 4).sort((a, b) => b.match * b.score - a.match * a.score)[0];
    if (fan) reasons.push(`${nameOf(fan.userId)} rated it ★ ${fan.score.toFixed(1)}`);
    let anchor = null;
    for (const x of loved) {
      const shared = (x.show.genres || []).filter((gg) => gs.includes(gg)).length;
      const needed = Math.min(2, gs.length);
      if (shared >= needed && shared > 0 && (!anchor || shared > anchor.shared)) anchor = { show: x.show, shared };
    }
    if (anchor) reasons.push(`Because you loved ${anchor.show.name}`);
    if (!reasons.length) {
      const top = gs.map((gg) => [gg, affinity(genre, gg)]).sort((a, b) => b[1] - a[1])[0];
      if (top && top[1] > 0.05) reasons.push(`You rate ${top[0].toLowerCase()} highly`);
      else if ((s.rating || 0) >= 8) reasons.push(`Critics' favorite · ${s.rating.toFixed(1)}/10 on TVmaze`);
    }
    if (!reasons.length) continue; // nothing to say about it: skip
    out.push({ show: s, score, reasons, anchor: anchor?.show.id || null });
  }

  out.sort((a, b) => b.score - a.score);
  const scores = new Map(out.map((p) => [p.show.id, p])); // every candidate, for Surprise Me

  // ── 4. keep it varied: at most 3 picks "because of" the same show
  const perAnchor = new Map();
  const picks = [];
  for (const p of out) {
    if (p.anchor) {
      const n = perAnchor.get(p.anchor) || 0;
      if (n >= 3) continue;
      perAnchor.set(p.anchor, n + 1);
    }
    picks.push(p);
    if (picks.length >= limit) break;
  }
  return { ready: true, rated: rated.length, picks, scores };
}
