"""Turn the extracted VALORANT series into the small JSON files the Long Angle app reads.

    python pipeline/build.py --data ../stl-hackathon-2026-grid-starter --cache .cache/val --out web/data

Definitions (also in the README):
  engagement  one sniper fight: damage and kill events by the same player with the same weapon within 1.5 s
  round time  seconds since the barriers dropped (end of the buy phase)
  depth       position along the line from the defenders' buy-phase centre to the attackers' buy-phase centre
              of that map: 0 = defender setup, 1 = attacker spawn
  forward     a defender fighting deeper than the median of every defender with that weapon on that map
              (an attacker: less deep than the attackers' median)
Only derived rows leave this script: engagement rows rounded to 1 m and 1 s, holder counts and medians.
"""
import argparse
import csv
import json
import os
import statistics
from collections import Counter, defaultdict

WEAPONS = ('operator', 'odin', 'outlaw', 'marshal')
SAME_FIGHT_MS = 1500
CELL = 200  # cm: 2 m cells for the map footprint
MIN_ROUNDS = 12  # a team/map/side needs this many rounds to appear in the app


def read_csv(path, title='val'):
    with open(path, encoding='utf-8') as fh:
        rows = [r for r in csv.DictReader(fh) if r.get('title', title) == title]
    return rows


def merge_fights(events, gap_ms=SAME_FIGHT_MS):
    """Collapse damage/kill events of one player and weapon that are less than gap_ms apart into one fight."""
    last, out = {}, []
    for e in sorted(events, key=lambda ev: ev['t']):
        k = (e['g'], e['r'], e['p'], e['w'])
        prev = last.get(k)
        if prev is not None and e['t'] - prev['t_last'] < gap_ms:
            prev['kill'] = prev['kill'] or e['k'] == 'kill'
            prev['t_last'] = e['t']
            continue
        fight = dict(e, kill=e['k'] == 'kill', t_last=e['t'])
        last[k] = fight
        out.append(fight)
    return out


def depth(xy, axis):
    """Projection of xy on the defender->attacker axis: 0 at the defender centre, 1 at the attacker centre."""
    (dx, dy), (ax, ay) = axis
    vx, vy = ax - dx, ay - dy
    n2 = vx * vx + vy * vy
    return ((xy[0] - dx) * vx + (xy[1] - dy) * vy) / n2 if n2 else 0.0


def is_forward(d, side, median):
    return d > median if side == 'defender' else d < median


def handoffs(holders_by_round):
    """holders_by_round: list of (game, round_no, holder or None) in play order.
    Returns (changed, pairs): consecutive rounds of one game that both had a holder, and how many changed hands."""
    changed = pairs = 0
    prev = None
    for g, n, h in holders_by_round:
        if prev and prev[0] == g and prev[1] == n - 1 and prev[2] and h:
            pairs += 1
            changed += prev[2] != h
        prev = (g, n, h)
    return changed, pairs


def build(data_dir, cache_dir, out_dir):
    meta = os.path.join(data_dir, 'meta')
    games = {g['game_id']: g for g in read_csv(os.path.join(meta, 'games.csv'))}
    teams = {t['team_id']: t['name'] for t in read_csv(os.path.join(meta, 'teams.csv'))}
    roster = {(r['game_id'], r['player_id']): r for r in read_csv(os.path.join(meta, 'rosters.csv'))}

    buy_pts = defaultdict(lambda: defaultdict(list))  # map -> side -> [(x, y)]
    footprint = defaultdict(Counter)
    rounds = defaultdict(list)  # (team, map, side) -> [(game, n, {weapon: holder name})]
    fights = []

    for name in sorted(os.listdir(cache_dir)):
        if not name.endswith('.json'):
            continue
        with open(os.path.join(cache_dir, name), encoding='utf-8') as fh:
            s = json.load(fh)
        act = {(r['g'], r['n']): r for r in s['rounds'] if 'action' in r and r['g'] in games}
        for (g, n), r in act.items():
            mp = games[g]['map']
            for team, side in (r.get('sides') or {}).items():
                if side not in ('attacker', 'defender'):
                    continue
                held = {}
                for h in r.get('snipers') or []:
                    if h.get('team') == team and h.get('w') in WEAPONS and h['w'] not in held:
                        ro = roster.get((g, h['p']), {})
                        held[h['w']] = (ro.get('player_name') or h['p'],
                                        ro.get('character_name') or h.get('agent') or '')
                rounds[(team, mp, side)].append((g, n, held))
        for c in s['casts']:
            r = act.get((c.get('g'), c.get('r')))
            if not c.get('xy') or c.get('g') not in games:
                continue
            mp = games[c['g']]['map']
            footprint[mp][(int(c['xy'][0] // CELL), int(c['xy'][1] // CELL))] += 1
            if r and c['t'] < r['action']:
                side = (r.get('sides') or {}).get(c.get('team'))
                if side in ('attacker', 'defender'):
                    buy_pts[mp][side].append(c['xy'])
        for f in merge_fights([e for e in s.get('sniper', []) if e.get('w') in WEAPONS and e.get('xy')]):
            r = act.get((f['g'], f['r']))
            if not r:
                continue
            side = (r.get('sides') or {}).get(f['team']) or f.get('side')
            if side not in ('attacker', 'defender'):
                continue
            ro = roster.get((f['g'], f['p']), {})
            fights.append({'map': games[f['g']]['map'], 'team': f['team'], 'side': side, 'w': f['w'],
                           'player': ro.get('player_name') or f['p'], 'xy': f['xy'], 'txy': f.get('txy'),
                           'rt': (f['t'] - r['action']) / 1000, 'kill': f['kill'], 'g': f['g']})
            footprint[games[f['g']]['map']][(int(f['xy'][0] // CELL), int(f['xy'][1] // CELL))] += 1

    axis = {}
    for mp, sides in buy_pts.items():
        if sides.get('defender') and sides.get('attacker'):
            axis[mp] = tuple((statistics.fmean(p[0] for p in sides[sd]), statistics.fmean(p[1] for p in sides[sd]))
                             for sd in ('defender', 'attacker'))
    league = defaultdict(dict)  # map -> 'side|weapon' -> median depth
    by_msw = defaultdict(list)
    for f in fights:
        if f['map'] in axis:
            f['d'] = depth(f['xy'], axis[f['map']])
            by_msw[(f['map'], f['side'], f['w'])].append(f['d'])
    for (mp, side, w), ds in by_msw.items():
        if len(ds) >= 20:
            league[mp][f'{side}|{w}'] = round(statistics.median(ds), 4)

    fights_by_key = defaultdict(list)
    for f in fights:
        fights_by_key[(f['team'], f['map'], f['side'])].append(f)

    os.makedirs(out_dir, exist_ok=True)
    coverage, per_map = defaultdict(dict), defaultdict(dict)
    for key, rr in rounds.items():
        team, mp, side = key
        if len(rr) < MIN_ROUNDS or mp not in axis:
            continue
        rr.sort(key=lambda x: (games[x[0]]['started_at'], x[1]))
        gl = sorted({g for g, _, _ in rr}, key=lambda g: games[g]['started_at'])
        dates = [games[g]['started_at'][:10] for g in gl]
        patches = sorted({games[g]['patch'] for g in gl if games[g].get('patch')},
                         key=lambda p: [int(x) if x.isdigit() else x for x in p.split('.')])
        players, weapons = [], {}
        pid = {}

        def idx(player_name):
            if player_name not in pid:
                pid[player_name] = len(players)
                players.append(player_name)
            return pid[player_name]

        for w in WEAPONS:
            held = [(g, n, h.get(w)) for g, n, h in rr]
            poss = [h for _, _, h in held if h]
            med = league[mp].get(f'{side}|{w}')
            eng = []
            for f in fights_by_key.get(key, []):
                if f['w'] != w or med is None:
                    continue
                t = f.get('txy') or f['xy']
                eng.append([round(f['xy'][0] / 100), round(f['xy'][1] / 100), round(t[0] / 100), round(t[1] / 100),
                            round(f['rt']), int(f['kill']), idx(f['player']), int(is_forward(f['d'], side, med))])
            if not poss and not eng:
                continue
            changed, pairs = handoffs([(g, n, h[0] if h else None) for g, n, h in held])
            weapons[w] = {'poss': len(poss), 'holders': Counter(h[0] for h in poss).most_common(),
                          'agents': Counter(h[1] for h in poss if h[1]).most_common(),
                          'handoffs': [changed, pairs], 'eng': eng}
        if not weapons:
            continue
        coverage[team].setdefault(mp, {})[side] = len(rr)
        per_map[mp][f'{team}|{side}'] = {
            'rounds': len(rr), 'games': len(gl), 'first': dates[0], 'last': dates[-1],
            'patches': patches[:1] + (['…', patches[-1]] if len(patches) > 2 else patches[1:]),
            'players': players, 'weapons': weapons,
        }

    maps_out = []
    for mp, blocks in per_map.items():
        cells = [k for k, n in footprint[mp].items() if n >= 2]
        xs, ys = sorted(k[0] for k in cells), sorted(k[1] for k in cells)
        lo_x, hi_x = xs[int(len(xs) * 0.003)], xs[int(len(xs) * 0.997) - 1]
        lo_y, hi_y = ys[int(len(ys) * 0.003)], ys[int(len(ys) * 0.997) - 1]
        bounds = {'minx': (lo_x - 3) * CELL, 'miny': (lo_y - 3) * CELL, 'maxx': (hi_x + 4) * CELL,
                  'maxy': (hi_y + 4) * CELL}
        ox, oy = lo_x - 3, lo_y - 3
        fp = [[ix - ox, iy - oy] for ix, iy in cells if lo_x - 3 <= ix <= hi_x + 3 and lo_y - 3 <= iy <= hi_y + 3]
        (dx, dy), (ax, ay) = axis[mp]
        with open(os.path.join(out_dir, f'map_{mp}.json'), 'w', encoding='utf-8') as fh:
            json.dump({'map': mp, 'cell': CELL, 'bounds': bounds, 'footprint': fp,
                       'axis': [[round(dx), round(dy)], [round(ax), round(ay)]], 'league': league[mp],
                       'teams': blocks}, fh, separators=(',', ':'))
        maps_out.append(mp)

    names = {t: teams.get(t, t) for t in coverage}
    cloud9 = next((t for t, n in names.items() if n == 'Cloud9'), None)
    best = max(((t, mp, len(b['weapons'].get('operator', {}).get('eng', [])))
                for mp, blocks in per_map.items() for k, b in blocks.items()
                for t in [k.split('|')[0]] if k.endswith('|defender') and t != cloud9), key=lambda x: x[2])
    # Self-scout opens on the Cloud9 map with the most Operator fights on defense.
    own = [(mp, len(blocks[f'{cloud9}|defender']['weapons'].get('operator', {}).get('eng', [])))
           for mp, blocks in per_map.items() if f'{cloud9}|defender' in blocks]
    self_map = max(own, key=lambda x: x[1])[0] if own else None
    index = {'maps': sorted(maps_out), 'teams': names, 'coverage': coverage, 'cloud9': cloud9, 'selfMap': self_map,
             'defaultTeam': best[0], 'defaultMap': best[1], 'weapons': list(WEAPONS),
             'note': "Derived from the official GRID data of the Sky's The Limit 2026 hackathon."}
    with open(os.path.join(out_dir, 'index.json'), 'w', encoding='utf-8') as fh:
        json.dump(index, fh, separators=(',', ':'))
    return index


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--data', default=os.environ.get('STL_DATA_DIR', '../stl-hackathon-2026-grid-starter'))
    ap.add_argument('--cache', default='.cache/val')
    ap.add_argument('--out', default='web/data')
    args = ap.parse_args()
    idx = build(args.data, args.cache, args.out)
    print(f"{len(idx['maps'])} maps, {len(idx['teams'])} teams -> {args.out}")


if __name__ == '__main__':
    main()
