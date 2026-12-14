// node --test tests/test_logic.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { bucketOf, byBucket, gridRef, topSpots, read, counterPlan } from '../web/logic.js';

const B = { minx: 0, miny: 0, maxx: 10000, maxy: 10000 };
// [x_m, y_m, tx_m, ty_m, round_time_s, kill, player, forward]
const row = (x, y, rt, fwd, kill = 0) => [x, y, x + 5, y, rt, kill, 0, fwd];

test('round time buckets', () => {
  assert.equal(bucketOf(0), 'early');
  assert.equal(bucketOf(19.9), 'early');
  assert.equal(bucketOf(20), 'mid');
  assert.equal(bucketOf(39), 'mid');
  assert.equal(bucketOf(40), 'late');
});

test('counts per bucket', () => {
  const b = byBucket([row(1, 1, 5, 1, 1), row(1, 1, 8, 0), row(1, 1, 25, 1), row(1, 1, 70, 0, 1)]);
  assert.deepEqual(b.early, { n: 2, fwd: 1, kills: 1 });
  assert.deepEqual(b.mid, { n: 1, fwd: 1, kills: 0 });
  assert.deepEqual(b.late, { n: 1, fwd: 0, kills: 1 });
});

test('grid reference in metres against bounds in centimetres', () => {
  assert.equal(gridRef(5, 95, B), 'A1');
  assert.equal(gridRef(95, 5, B), 'J10');
  assert.equal(gridRef(55, 45, B), 'F6');
});

test('top spots rank squares by fights and keep the time split', () => {
  const s = topSpots([row(55, 45, 5, 1), row(56, 46, 25, 0), row(5, 95, 5, 1)], B, 2);
  assert.deepEqual(s.map((x) => [x.cell, x.n, x.early, x.mid]), [['F6', 2, 1, 1], ['A1', 1, 1, 0]]);
});

test('read needs five fights in both windows', () => {
  const few = [row(1, 1, 5, 1), row(1, 1, 25, 0)];
  assert.equal(read(few), null);
});

test('read classifies an early push and writes a counter-plan with the square', () => {
  const eng = [...Array(10)].map((_, i) => row(55, 45, 5, i < 8 ? 1 : 0)).concat([...Array(6)].map(() => row(55, 45, 30, 0)));
  const r = read(eng);
  assert.equal(r.kind, 'early-push');
  assert.equal(Math.round(r.early * 100), 80);
  assert.equal(r.mid, 0);
  const plan = counterPlan(r, { cell: 'F6' }, 'Sniper');
  assert.match(plan, /F6/);
  assert.match(plan, /after 0:20/);
});

test('read classifies steady forward and steady deep', () => {
  const fwd = [...Array(6)].map(() => row(1, 1, 5, 1)).concat([...Array(6)].map(() => row(1, 1, 30, 1)));
  assert.equal(read(fwd).kind, 'always-forward');
  const deep = [...Array(6)].map(() => row(1, 1, 5, 0)).concat([...Array(6)].map(() => row(1, 1, 30, 0)));
  assert.equal(read(deep).kind, 'always-back');
});
