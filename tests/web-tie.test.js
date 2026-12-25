import { test } from 'node:test';
import assert from 'node:assert/strict';
import { places, route, sides } from '../src/web/tie.mjs';

const box = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height });
const inside = (b, [p, q]) => Math.min(p.x, q.x) < b.right && Math.max(p.x, q.x) > b.left
  && Math.min(p.y, q.y) < b.bottom && Math.max(p.y, q.y) > b.top;
const parts = (path) => path.slice(1).map((q, i) => [path[i], q]);
const straight = (path) => parts(path).every(([p, q]) => p.x === q.x || p.y === q.y);

test('the path goes around a box that is between the two ends, in straight parts', () => {
  const wall = box(40, -50, 20, 100);
  const path = route([{ x: 0, y: 0 }], [{ x: 100, y: 0 }], [wall]);
  assert.deepEqual([path[0], path.at(-1)], [{ x: 0, y: 0 }, { x: 100, y: 0 }]);
  assert.ok(straight(path));
  assert.ok(parts(path).every((part) => !inside(wall, part)));
  assert.ok(path.length > 2, 'it has a bend');
});

test('a free way is one straight part', () => {
  assert.deepEqual(route([{ x: 0, y: 5 }], [{ x: 50, y: 5 }], [box(0, 20, 50, 10)]), [{ x: 0, y: 5 }, { x: 50, y: 5 }]);
});

test('no free path gives null', () => {
  const ring = [box(-20, -20, 40, 10), box(-20, 10, 40, 10), box(-20, -20, 10, 40), box(10, -20, 10, 40)];
  assert.equal(route([{ x: 0, y: 0 }], [{ x: 100, y: 0 }], ring), null);
});

test('the line starts and ends on the edges of the two boxes', () => {
  const card = box(0, 0, 40, 40);
  const desk = box(100, 0, 40, 40);
  const path = route(sides(card, 4), sides(desk, 4), [card, desk]);
  assert.equal(path[0].x, card.right);
  assert.equal(path.at(-1).x, desk.left);
  assert.ok(straight(path));
});

test('places: inside the window, over no kept box, the nearest first', () => {
  const desk = box(10, 10, 100, 100);
  const sign = box(120, 10, 100, 20);
  const found = places({ width: 80, height: 60 }, desk, [desk, sign], { width: 400, height: 300 }, 8);
  assert.ok(found.length > 1);
  for (const card of found) {
    assert.ok(card.left >= 0 && card.top >= 0 && card.right <= 400 && card.bottom <= 300);
    for (const b of [desk, sign]) assert.ok(card.right <= b.left || card.left >= b.right || card.bottom <= b.top || card.top >= b.bottom);
  }
  assert.ok(found[0].top < 150 && found[0].left < 200, 'near the desk');
  assert.deepEqual(places({ width: 500, height: 60 }, desk, [desk], { width: 400, height: 300 }, 8), []);
});
