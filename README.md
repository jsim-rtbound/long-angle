# Long Angle

**Where does their sniper fight, and does that change with the round clock?**

Long Angle is an Operator tendency profiler for VALORANT and Game Changers coaches (Category 1, Operator Tendency & Sniper Profiler). It reads the official GRID data of the Sky's The Limit 2026 hackathon and was built in IntelliJ IDEA.

## Definitions

A profiler is only as good as its definitions, so here they are first. Every number in the app follows these.

| Term | Definition |
|---|---|
| **Fight** | One sniper engagement: damage and kill events by the same player with the same weapon less than 1.5 s apart. The position is where the shooter stood. |
| **Round time** | Seconds since the barriers dropped (end of the buy phase). Windows: 0-20 s, 20-40 s, 40 s and later. |
| **Depth** | Position along the line from the defenders' buy-phase centre to the attackers' buy-phase centre on that map. 0 = defender setup, 1 = attacker spawn. Both centres come from every utility cast made during buy phase in the data set. |
| **Forward** | A defender fight deeper than the median of all defender fights with that weapon on that map. For attackers, less deep than the attackers' median. So "forward" always means "closer to the enemy than a typical sniper there". |
| **Holder** | The player who had the weapon in hand when the barriers dropped. |
| **Hand-off** | Two back-to-back rounds of one map, both with a holder, and a different holder in the second. |

## The principle

A sniper's habit is a pair: a place and a time. "He plays forward on Lotus" is not enough to plan against. "He plays forward in the first 20 seconds and is gone by 0:30" is. So Long Angle splits every fight by round time and shows the forward share of each window, with the count.

## Applied: one example from the data

Wadadaa, Lotus defense (154 rounds, 13 maps, April 2025 to May 2026):

- The Operator was in hand when the barriers dropped in **72 of 154 rounds (47%)**.
- **StarBound** held it in **62 of those 72 rounds (86%)**, on Chamber in 71. It changed hands in **2 of 33** back-to-back rounds.
- StarBound's fights: **69% forward in 0-20 s (9/13)**, **0% forward in 20-40 s (0/6)**.

The plan writes itself, and the app writes it: clear the early forward angle with utility before contact, or hit after 0:20 when it is usually empty.

## What the screen shows

- **Map.** Every fight of the selected player is a dot where they stood, coloured by round-time window, with a thin line to the player they hit. Filled dot = forward, ring = deep, dark centre = kill. Other players' fights stay as faint grey points. A dashed line marks the median depth for this side and weapon, with an arrow toward the enemy.
- **Window chips.** Show or hide 0-20 s, 20-40 s and 40 s +.
- **Evidence.** Rounds, maps, dates, patches, and how often the weapon was in hand.
- **The read.** Forward share per window with counts, the square of the forward fights, the busiest square overall, and a counter-plan for Cloud9. The read appears only when there are at least 5 fights in both 0-20 s and 20-40 s; otherwise the app says how many there are.
- **Who holds it.** Holder share by player and agent, and hand-offs.
- **Filters.** Team, map, side, weapon (Operator, Odin, Outlaw, Marshal), player.
- **Self-scout.** One button opens Cloud9 on the map with the most Cloud9 Operator fights.

## Verification

- 857 VALORANT series extracted with 0 errors. The app holds 19,267 sniper fights after merging damage and kill events (9,109 Operator, 5,553 Outlaw, 3,348 Odin, 1,257 Marshal), from 159 teams, 13 maps and 1,729 team-map-side blocks with at least 12 rounds (78,507 team-rounds).
- 12 automated tests pass: 7 JavaScript tests for windows, grid references, spot ranking, the read and the counter-plan; 5 Python tests for fight merging, depth, the forward rule and hand-offs.
- The data is never committed. `web/data/` holds derived rows: one row per fight (rounded to 1 m and 1 s), holder counts, medians and a map footprint.

## Run it

```bash
pip install -r requirements.txt
python pipeline/extract.py                  # GRID feeds -> .cache/val (git-ignored)
python pipeline/build.py --data ../stl-hackathon-2026-grid-starter --cache .cache/val --out web/data
python -m http.server 8000 --directory web  # open http://localhost:8000
node --test tests/test_logic.mjs && python -m pytest tests
```

`web/data/` is already built, so the last two lines are enough to run and test the app.

## JetBrains tools

IntelliJ IDEA 2025.3 with the Python plugin. See [`docs/jetbrains.md`](docs/jetbrains.md).

## Limits

- GRID gives the shooter's position when they hit someone, not every angle they held. A player who holds an angle and never fires there is invisible.
- Depth is one axis per map. On three-site maps it measures "toward the attackers" in general, not per site.
- Samples per player and map are small (often 10 to 80 fights). The app always prints them.
- The map background is a footprint of where players stood, not Riot map art.

MIT License.
