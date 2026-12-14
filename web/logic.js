// Long Angle logic. Pure functions, unit-tested in tests/test_logic.mjs.
// Engagement row: [x_m, y_m, target_x_m, target_y_m, round_time_s, kill, player_index, forward]
export const BUCKETS = [
  { key: 'early', label: '0-20 s', lo: -Infinity, hi: 20 },
  { key: 'mid', label: '20-40 s', lo: 20, hi: 40 },
  { key: 'late', label: '40 s +', lo: 40, hi: Infinity },
];

export function bucketOf(rt) {
  return BUCKETS.find((b) => rt >= b.lo && rt < b.hi).key;
}

// Per time bucket: fights, forward fights, kills.
export function byBucket(eng) {
  const out = Object.fromEntries(BUCKETS.map((b) => [b.key, { n: 0, fwd: 0, kills: 0 }]));
  for (const e of eng) {
    const o = out[bucketOf(e[4])];
    o.n += 1; o.fwd += e[7]; o.kills += e[5];
  }
  return out;
}

export function share(a, b) { return b ? a / b : 0; }

// Grid reference (A1..J10) for a point in metres, using map bounds in centimetres.
export function gridRef(xm, ym, b, cols = 10, rows = 10) {
  const x = xm * 100, y = ym * 100;
  const cx = Math.min(cols - 1, Math.max(0, Math.floor(((x - b.minx) / (b.maxx - b.minx)) * cols)));
  const cy = Math.min(rows - 1, Math.max(0, Math.floor(((b.maxy - y) / (b.maxy - b.miny)) * rows)));
  return String.fromCharCode(65 + cx) + (cy + 1);
}

// Squares where the player fights most, with the time split of those fights.
export function topSpots(eng, bounds, limit = 3) {
  const m = new Map();
  for (const e of eng) {
    const k = gridRef(e[0], e[1], bounds);
    const s = m.get(k) || { cell: k, n: 0, early: 0, mid: 0, late: 0, fwd: 0 };
    s.n += 1; s[bucketOf(e[4])] += 1; s.fwd += e[7];
    m.set(k, s);
  }
  return [...m.values()].sort((p, q) => q.n - p.n || p.cell.localeCompare(q.cell)).slice(0, limit);
}

// Main holder: the player who most often had the weapon when the barriers dropped.
export function mainHolder(weapon) {
  return weapon && weapon.holders.length ? weapon.holders[0][0] : null;
}

// The coach-facing read for one player. Returns null when the sample is too thin to say anything.
export function read(eng, minEach = 5) {
  const b = byBucket(eng);
  if (b.early.n < minEach || b.mid.n < minEach) return null;
  const early = share(b.early.fwd, b.early.n), mid = share(b.mid.fwd, b.mid.n);
  const drop = early - mid;
  const kind = drop >= 0.3 ? 'early-push' : drop <= -0.3 ? 'late-push' : early >= 0.6 && mid >= 0.6 ? 'always-forward'
    : early <= 0.4 && mid <= 0.4 ? 'always-back' : 'mixed';
  return { early, mid, drop, kind, b };
}

// A counter-plan sentence for Cloud9, from the read and the top spot. Data only, no invented lineups.
export function counterPlan(r, spot, name) {
  if (!r) return null;
  const pc = (v) => `${Math.round(v * 100)}%`;
  const at = spot ? ` around ${spot.cell}` : '';
  switch (r.kind) {
    case 'early-push':
      return `${name} takes forward fights early${at} (${pc(r.early)} of 0-20 s fights) and backs off later (${pc(r.mid)} in 20-40 s). Clear${at} with utility before contact, or hit after 0:20 when the forward angle is usually empty.`;
    case 'late-push':
      return `${name} starts passive (${pc(r.early)} forward in 0-20 s) and pushes up later (${pc(r.mid)} in 20-40 s). Take early map control${at}; expect a re-peek after 0:20.`;
    case 'always-forward':
      return `${name} fights forward in both windows (${pc(r.early)} / ${pc(r.mid)}). Treat${at} as an Operator duel every round: flash or drone it before any dry peek.`;
    case 'always-back':
      return `${name} holds deep angles (${pc(r.early)} / ${pc(r.mid)} forward). Default and take space early; the first contact will be near the site.`;
    default:
      return `${name} mixes forward and deep angles (${pc(r.early)} / ${pc(r.mid)}). No safe timing read; play the spot${at}, not the clock.`;
  }
}
