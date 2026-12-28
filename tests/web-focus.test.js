// The focus after an update, and the Tab order of the card. tests/focus-check.js runs both in a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nextDesk } from '../src/web/client.js';

test('a desk that is gone: the next desk that stays, else the one before it, else none', () => {
  const before = ['a', 'b', 'c', 'd'];
  const after = (gone, ...stay) => nextDesk({ gone, before, after: stay });
  assert.equal(after('b', 'a', 'c', 'd'), 'c');
  assert.equal(after('b', 'a', 'd'), 'd');
  assert.equal(after('c', 'a', 'b'), 'b');
  assert.equal(after('d', 'b', 'a'), 'b', 'the nearest one before it, in the old order');
  assert.equal(after('a'), undefined);
});

test('a corner item: the last desk of the bot, else another of its desks, else a new lead desk', () => {
  const from = (over) => nextDesk({ corner: ['a', 'b'], before: ['x'], after: ['x', 'a', 'b'], leads: ['x', 'a', 'b'], ...over });
  assert.equal(from({ last: 'b' }), 'b');
  assert.equal(from({}), 'a');
  assert.equal(from({ last: 'x' }), 'a', 'a desk of another bot does not count');
  assert.equal(from({ last: 'a', after: ['x', 'b'] }), 'b');
  assert.equal(from({ after: ['x', 'n'], leads: ['x', 'n'] }), 'n');
  assert.equal(from({ after: ['x'], leads: ['x'] }), undefined);
});

// Node has no popover. Without `source`, Tab does not go from a desk to its card.
test('the card opens with its desk as the source', () => {
  const text = readFileSync(new URL('../src/web/client.js', import.meta.url), 'utf8');
  assert.deepEqual([...text.matchAll(/\.showPopover\(([^)]*)\)/g)].map((m) => m[1]), ['{ source: desk }']);
});
