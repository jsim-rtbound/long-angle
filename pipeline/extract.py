"""Usage: STL_DATA_DIR=../stl-hackathon-2026-grid-starter python pipeline/extract.py

One pass over every VALORANT series: ability casts (+ supplement position/aim), round timing and sides,
Operator/Odin holders at the end of the buy phase, and Operator/Odin damage/kill events with positions.
Output: one compact JSON per series in CACHE (outside any project repo — licensed data)."""
import csv
import json
import os
import sys
import time
from datetime import datetime
from multiprocessing import Pool
import zstandard

D = os.environ.get('STL_DATA_DIR', '../stl-hackathon-2026-grid-starter').rstrip('/\\') + '/'
CACHE = os.environ.get('LONGANGLE_CACHE', '.cache/val').rstrip('/\\') + '/'  # git-ignored
SNIPERS = ('operator', 'odin', 'outlaw', 'marshal')


def ms(iso):
    return int(datetime.fromisoformat(iso.replace('Z', '+00:00')).timestamp() * 1000)


def game_id_of(ev, cur):
    ss = ev.get('seriesState') or {}
    gs = ss.get('games') or []
    return gs[-1]['id'] if gs else cur


def pos(st):
    p = ((st or {}).get('game') or {}).get('position') or {}
    return [round(p['x'], 1), round(p['y'], 1)] if 'x' in p else None


def one(row):
    sid = row['series_id']
    out_path = CACHE + sid + '.json'
    if os.path.exists(out_path):
        return sid, 'cached'
    res = {'series_id': sid, 'rounds': [], 'casts': [], 'sniper': []}
    cur_game, cur_round = None, None
    try:
        with zstandard.open(D + row['file'], 'rt', encoding='utf-8') as fh:
            for line in fh:
                hit_round = '"round-ended-freezetime"' in line or '"game-started-round"' in line
                hit_cast = '"player-used-ability"' in line
                hit_snip = ('"player-damaged-player"' in line or '"player-killed-player"' in line) and any(
                    s in line for s in SNIPERS)
                if not (hit_round or hit_cast or hit_snip):
                    continue
                env = json.loads(line)
                t = ms(env['occurredAt'])
                for ev in env['events']:
                    typ = ev['type']
                    if typ == 'game-started-round':
                        cur_game = game_id_of(ev, cur_game)
                        segs = ((ev.get('actor') or {}).get('stateDelta') or {}).get('segments') or []
                        if segs:
                            cur_round = segs[-1].get('sequenceNumber', cur_round)
                        res['rounds'].append({'g': cur_game, 'n': cur_round, 'start': t})
                    elif typ == 'round-ended-freezetime':
                        cur_game = game_id_of(ev, cur_game)
                        st = (ev.get('actor') or {}).get('state') or {}
                        cur_round = st.get('sequenceNumber', cur_round)
                        g = ((ev.get('seriesState') or {}).get('games') or [{}])[-1]
                        sides, holders = {}, []
                        for tm in g.get('teams', []):
                            sides[tm['id']] = tm.get('side')
                            for pl in tm.get('players', []):
                                items = [it.get('id') for it in ((pl.get('inventory') or {}).get('items') or [])]
                                snip = [w for w in items if w in SNIPERS]
                                if snip:
                                    holders.append({'p': pl['id'], 'team': tm['id'], 'w': snip[0],
                                                    'agent': (pl.get('character') or {}).get('id')})
                        res['rounds'].append(
                            {'g': cur_game, 'n': cur_round, 'action': t, 'sides': sides, 'snipers': holders})
                    elif typ == 'player-used-ability':
                        a = ev['actor']
                        st = a.get('state') or {}
                        res['casts'].append(
                            {'e': ev['id'], 'g': game_id_of(ev, cur_game), 'r': cur_round, 't': t, 'p': a['id'],
                             'team': st.get('teamId'), 'side': st.get('side'), 'ab': (ev.get('target') or {}).get('id'),
                             'xy': pos(st)})
                    elif typ in ('player-damaged-player', 'player-killed-player'):
                        a = ev['actor']
                        sd = ((a.get('stateDelta') or {}).get('game') or {})
                        weapon = None
                        if typ == 'player-damaged-player':
                            for s in sd.get('damageDealtSources') or []:
                                n = ((s.get('source') or {}).get('name') or '')
                                if n in SNIPERS:
                                    weapon = n
                        else:
                            for n in (sd.get('weaponKills') or {}).keys():
                                if n in SNIPERS:
                                    weapon = n
                        if not weapon:
                            continue
                        st = a.get('state') or {}
                        tg = ev.get('target') or {}
                        res['sniper'].append({'k': 'kill' if typ.endswith('killed-player') else 'dmg', 'w': weapon,
                                              'g': game_id_of(ev, cur_game), 'r': cur_round,
                                              't': t, 'p': a['id'], 'team': st.get('teamId'), 'side': st.get('side'),
                                              'xy': pos(st),
                                              'tp': tg.get('id'), 'txy': pos(tg.get('state'))})
        # supplement: precise caster position + aim for each cast
        sup = {}
        if row.get('ability_supplement'):
            with zstandard.open(D + row['ability_supplement'], 'rt', encoding='utf-8') as fh:
                for line in fh:
                    r = json.loads(line)
                    q = r.get('quality')
                    it = r.get('interpolated')
                    if q == 'gap_exceeded':
                        fb, fa = r.get('frame_before'), r.get('frame_after')
                        cand = [f for f in (fb, fa) if f]
                        it = min(cand, key=lambda f: abs(f.get('offset_ms', 9e9))) if cand else None
                    if not it or not r.get('grid_event_id'):
                        continue
                    at, view = it['position'], it.get('view') or {}
                    sup[r['grid_event_id']] = [round(at['x'], 1), round(at['y'], 1), round(at.get('z', 0), 1),
                                               round(view.get('x', 0), 3), round(view.get('y', 0), 3),
                                               round(view.get('z', 0), 3), q]
        for c in res['casts']:
            s = sup.get(c['e'])
            if s:
                c['xy'] = s[:2]
                c['z'] = s[2]
                c['v'] = s[3:6]
                c['q'] = s[6]
        tmp = out_path + '.tmp'
        json.dump(res, open(tmp, 'w'), separators=(',', ':'))
        os.replace(tmp, out_path)
        return sid, f"ok casts={len(res['casts'])} rounds={len(res['rounds'])} sniper={len(res['sniper'])}"
    except Exception as e:  # keep going; report at the end
        return sid, f'ERR {type(e).__name__}: {e}'


def main():
    os.makedirs(CACHE, exist_ok=True)
    rows = list(csv.DictReader(open(D + 'val/series.csv', encoding='utf-8')))
    if len(sys.argv) > 1:
        rows = [r for r in rows if r['series_id'] in sys.argv[1:]]
    t0 = time.time()
    errs = 0
    with Pool(int(os.environ.get('WORKERS', '8'))) as pool:
        for i, (sid, msg) in enumerate(pool.imap_unordered(one, rows), 1):
            if msg.startswith('ERR'):
                errs += 1
                print(sid, msg, flush=True)
            if i % 50 == 0 or len(rows) < 5:
                print(i, len(rows), sid, msg, round(time.time() - t0), 's', flush=True)
    print('done', len(rows), 'errors', errs, round(time.time() - t0), 's')


if __name__ == '__main__':
    main()
