// Long Angle UI: pick an opponent, map, side and sniper; see where their sniper fights, split by round time.
import { BUCKETS, bucketOf, byBucket, share, topSpots, mainHolder, read, counterPlan } from './logic.js';

const $ = (id) => document.getElementById(id);
const canvas = $('map-canvas');
const ctx = canvas.getContext('2d');
const COLOR = { early: '#3ee0c5', mid: '#ffb547', late: '#8a9bb8' };
const S = { index: null, md: null, team: null, map: null, side: 'defender', weapon: 'operator', player: null,
  show: new Set(['early', 'mid', 'late']), view: null };

async function getJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const pct = (v) => `${Math.round(v * 100)}%`;
const teamName = (id) => S.index.teams[id] || id;
const block = () => S.md && S.md.teams[`${S.team}|${S.side}`];
const weapon = () => { const b = block(); return b && b.weapons[S.weapon]; };

async function init() {
  S.index = await getJson('data/index.json');
  const teams = Object.entries(S.index.teams).sort((a, b) => a[1].localeCompare(b[1]));
  $('team').replaceChildren(...teams.map(([id, n]) => new Option(n, id)));
  const q = new URLSearchParams(location.search);
  S.team = q.get('team') || S.index.defaultTeam;
  S.map = q.get('map') || S.index.defaultMap;
  $('team').value = S.team;
  $('team').onchange = () => { S.team = $('team').value; S.player = null; refreshMaps(); };
  $('map').onchange = () => { S.map = $('map').value; S.player = null; loadMap(); };
  $('side').onchange = () => { S.side = $('side').value; S.player = null; refreshControls(); };
  $('weapon').onchange = () => { S.weapon = $('weapon').value; S.player = null; refreshControls(); };
  $('player').onchange = () => { S.player = $('player').value; render(); };
  $('self').onclick = () => {
    const c9 = S.index.cloud9;
    if (!c9) return;
    S.team = c9; $('team').value = c9; S.player = null; S.side = 'defender'; $('side').value = 'defender';
    if (S.index.selfMap) S.map = S.index.selfMap;
    refreshMaps();
  };
  addEventListener('resize', render);
  buildChips();
  refreshMaps();
}

function buildChips() {
  $('chips').replaceChildren(...BUCKETS.map((b) => {
    const el = document.createElement('span');
    el.className = 'chip';
    el.dataset.key = b.key;
    el.innerHTML = `<i style="background:${COLOR[b.key]}"></i>${b.label} into the round`;
    el.onclick = () => { S.show.has(b.key) ? S.show.delete(b.key) : S.show.add(b.key); el.classList.toggle('off'); render(); };
    return el;
  }));
}

function refreshMaps() {
  const maps = S.index.coverage[S.team] || {};
  const names = Object.keys(maps).sort((a, b) => (maps[b].defender || 0) + (maps[b].attacker || 0) - (maps[a].defender || 0) - (maps[a].attacker || 0));
  $('map').replaceChildren(...names.map((m) => new Option(`${cap(m)} (${(maps[m].defender || 0) + (maps[m].attacker || 0)} rounds)`, m)));
  if (!names.includes(S.map)) S.map = names[0];
  $('map').value = S.map;
  loadMap();
}

async function loadMap() {
  if (!S.md || S.md.map !== S.map) S.md = await getJson(`data/map_${S.map}.json`);
  refreshControls();
}

function refreshControls() {
  const b = block();
  const ws = b ? S.index.weapons.filter((w) => b.weapons[w]) : [];
  $('weapon').replaceChildren(...ws.map((w) => new Option(cap(w), w)));
  if (!ws.includes(S.weapon)) S.weapon = ws[0] || 'operator';
  $('weapon').value = S.weapon;
  const w = weapon();
  const counts = new Map();
  for (const e of (w ? w.eng : [])) counts.set(b.players[e[6]], (counts.get(b.players[e[6]]) || 0) + 1);
  const names = [...counts.keys()].sort((p, q) => counts.get(q) - counts.get(p));
  $('player').replaceChildren(...names.map((n) => new Option(`${n} (${counts.get(n)} fights)`, n)));
  if (!S.player || !names.includes(S.player)) S.player = names.includes(mainHolder(w)) ? mainHolder(w) : names[0] || null;
  if (S.player) $('player').value = S.player;
  render();
}

// ---------- map ----------
function fit() {
  const dpr = devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = w * dpr; canvas.height = h * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const b = S.md.bounds;
  const s = Math.min((w - 40) / (b.maxx - b.minx), (h - 40) / (b.maxy - b.miny));
  S.view = { s, ox: (w - (b.maxx - b.minx) * s) / 2, oy: (h - (b.maxy - b.miny) * s) / 2, b, w, h };
}
const toScreen = (x, y) => ({ x: S.view.ox + (x - S.view.b.minx) * S.view.s, y: S.view.oy + (S.view.b.maxy - y) * S.view.s });
const m2s = (xm, ym) => toScreen(xm * 100, ym * 100);

function playerFights() {
  const b = block(), w = weapon();
  if (!b || !w) return [];
  const pi = b.players.indexOf(S.player);
  return w.eng.filter((e) => e[6] === pi);
}

function render() {
  if (!S.md) return;
  fit();
  const { w, h, s } = S.view;
  const md = S.md;
  ctx.clearRect(0, 0, w, h);
  const cell = md.cell * s + 0.6;
  ctx.fillStyle = '#1a2840';
  for (const [ix, iy] of md.footprint) {
    const p = toScreen(md.bounds.minx + ix * md.cell, md.bounds.miny + (iy + 1) * md.cell);
    ctx.fillRect(p.x, p.y, cell, cell);
  }
  drawGrid();
  drawDepthLine();
  const b = block(), wp = weapon();
  if (b && wp) {
    const pi = b.players.indexOf(S.player);
    for (const e of wp.eng) if (e[6] !== pi && S.show.has(bucketOf(e[4]))) drawFight(e, true);
    for (const e of wp.eng) if (e[6] === pi && S.show.has(bucketOf(e[4]))) drawFight(e, false);
  }
  renderPanels();
}

function drawGrid() {
  const { b } = S.view;
  ctx.strokeStyle = 'rgba(159,179,209,0.10)';
  ctx.fillStyle = 'rgba(159,179,209,0.45)';
  ctx.font = '600 11px system-ui';
  for (let i = 0; i <= 10; i++) {
    const x = b.minx + (i / 10) * (b.maxx - b.minx), y = b.miny + (i / 10) * (b.maxy - b.miny);
    const p1 = toScreen(x, b.miny), p2 = toScreen(x, b.maxy), q1 = toScreen(b.minx, y), q2 = toScreen(b.maxx, y);
    ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(q1.x, q1.y); ctx.lineTo(q2.x, q2.y); ctx.stroke();
    if (i < 10) {
      const c = toScreen(b.minx + ((i + 0.5) / 10) * (b.maxx - b.minx), b.maxy);
      ctx.fillText(String.fromCharCode(65 + i), c.x - 3, c.y - 6);
      const r = toScreen(b.minx, b.maxy - ((i + 0.5) / 10) * (b.maxy - b.miny));
      ctx.fillText(String(i + 1), r.x - 16, r.y + 4);
    }
  }
}

// The median-depth line for this side and weapon: fights beyond it count as forward.
function drawDepthLine() {
  const med = S.md.league[`${S.side}|${S.weapon}`];
  if (med === undefined) return;
  const [[dx, dy], [ax, ay]] = S.md.axis;
  const px = dx + (ax - dx) * med, py = dy + (ay - dy) * med;
  const len = Math.hypot(ax - dx, ay - dy) || 1;
  const nx = -(ay - dy) / len, ny = (ax - dx) / len, L = 1e6;
  const a = toScreen(px - nx * L, py - ny * L), c = toScreen(px + nx * L, py + ny * L);
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.setLineDash([8, 8]); ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(c.x, c.y); ctx.stroke();
  // arrow toward the enemy side
  const enemy = S.side === 'defender' ? 1 : -1;
  const p = toScreen(px, py), q = toScreen(px + (ax - dx) * 0.12 * enemy, py + (ay - dy) * 0.12 * enemy);
  ctx.setLineDash([]); ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.font = '700 12px system-ui';
  ctx.fillText('forward', q.x + 6, q.y + 4);
  ctx.restore();
}

function drawFight(e, faint) {
  const p = m2s(e[0], e[1]), t = m2s(e[2], e[3]);
  const col = COLOR[bucketOf(e[4])];
  if (faint) {
    ctx.fillStyle = 'rgba(138,155,184,0.25)';
    ctx.beginPath(); ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2); ctx.fill();
    return;
  }
  ctx.strokeStyle = col + '66'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(t.x, t.y); ctx.stroke();
  ctx.beginPath(); ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
  if (e[7]) { ctx.fillStyle = col; ctx.fill(); } else { ctx.lineWidth = 2.2; ctx.strokeStyle = col; ctx.stroke(); }
  if (e[5]) { ctx.fillStyle = '#0b111b'; ctx.beginPath(); ctx.arc(p.x, p.y, 2, 0, Math.PI * 2); ctx.fill(); }
}

// ---------- panels ----------
function renderPanels() {
  const b = block(), w = weapon();
  const sideName = S.side === 'defender' ? 'defense' : 'attack';
  if (!b || !w) {
    $('evidence').innerHTML = `<h3>Evidence</h3><p class="muted">No ${sideName} sniper data for ${teamName(S.team)} on ${cap(S.map)}.</p>`;
    ['read', 'time', 'holders'].forEach((id) => { $(id).innerHTML = ''; });
    return;
  }
  $('evidence').innerHTML = `<h3>Evidence</h3>
    <div><b>${teamName(S.team)}</b> · ${cap(S.map)} · ${sideName}</div>
    <div class="big">${b.rounds} rounds</div>
    <div class="muted">${b.games} maps played · ${b.first} → ${b.last} · patches ${b.patches.join(', ')}</div>
    <div>${cap(S.weapon)} in hand when the barriers dropped: <b>${w.poss}/${b.rounds}</b> rounds (${pct(share(w.poss, b.rounds))})</div>`;

  const mine = playerFights();
  const r = read(mine);
  const spot = topSpots(mine, S.md.bounds, 1)[0];
  // the counter-plan names the square of the forward fights in the window the read is about
  const win = r && r.kind === 'late-push' ? 'mid' : 'early';
  const planSpot = topSpots(mine.filter((e) => e[7] && bucketOf(e[4]) === win), S.md.bounds, 1)[0];
  const bb = byBucket(mine);
  $('read').innerHTML = `<h3>The read · ${S.player || '—'}</h3>` + (r
    ? `<div class="headline"><b>${pct(r.early)}</b> of 0-20 s fights forward <span class="muted">(${bb.early.fwd}/${bb.early.n})</span><br>
       <b>${pct(r.mid)}</b> of 20-40 s fights forward <span class="muted">(${bb.mid.fwd}/${bb.mid.n})</span></div>
       ${planSpot ? `<div class="ins">Forward ${win === 'early' ? '0-20 s' : '20-40 s'} fights most often from <b>${planSpot.cell}</b>: ${planSpot.n} of ${bb[win].fwd}.</div>` : ''}
       ${spot ? `<div class="ins">All fights, busiest square <b>${spot.cell}</b>: ${spot.n} of ${mine.length} (${spot.early} in 0-20 s, ${spot.mid} in 20-40 s, ${spot.late} later).</div>` : ''}
       <div class="plan"><span>For Cloud9</span>${counterPlan(r, planSpot, S.player)}</div>`
    : `<p class="muted">${mine.length} fights for ${S.player || 'this player'}; at least 5 in both 0-20 s and 20-40 s are needed for a timing read.</p>`);

  $('time').innerHTML = '<h3>Forward share by round time</h3>' + BUCKETS.map((k) => {
    const o = bb[k.key], v = share(o.fwd, o.n);
    return `<div class="bar"><span class="lab">${k.label}</span><span class="track"><span style="width:${Math.round(v * 100)}%;background:${COLOR[k.key]}"></span></span>
      <span class="val">${o.n ? pct(v) : '–'} <small>${o.fwd}/${o.n} · ${o.kills} kills</small></span></div>`;
  }).join('');

  const total = w.poss || 1;
  $('holders').innerHTML = `<h3>Who holds the ${cap(S.weapon)}</h3>` +
    (w.holders.length ? w.holders.slice(0, 4).map(([n, c]) => `<div class="bar"><span class="lab">${n}</span><span class="track"><span style="width:${Math.round(100 * c / total)}%"></span></span><span class="val">${pct(c / total)} <small>${c}/${w.poss}</small></span></div>`).join('')
      + `<div class="muted" style="margin-top:6px">Agents: ${w.agents.slice(0, 3).map(([a, c]) => `${cap(a)} ${c}`).join(' · ') || '—'}</div>`
      + `<div class="muted">Changed hands in ${w.handoffs[0]} of ${w.handoffs[1]} back-to-back rounds with the ${cap(S.weapon)}.</div>`
      : '<p class="muted">No round started with this weapon in hand.</p>');
}

globalThis.__longangle = { S, toScreen, m2s }; // used by the demo recorder and browser tests
init().catch((e) => { document.body.insertAdjacentHTML('beforeend', `<pre style="color:#ff6b4a;padding:18px">${e.message}</pre>`); });
