// The cut of a text of an agent, through the model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildModel } from '../src/model.js';
import { NOW, agent, worktree, raw } from './fixtures/make.js';

const FAMILY = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}'; // one emoji, 7 code points
const cut = (value) => {
  const input = raw({ worktrees: [worktree([agent({ toolName: value, lastAssistantMessage: value })])] });
  const [{ tool, words }] = buildModel(input, input.config, NOW).departments[0].desks;
  assert.equal(tool, words);
  return words;
};
const x = (n) => 'x'.repeat(n);

test('the cut at 160 code points does not split a joined emoji', () => {
  assert.equal(cut(`${x(153)}${FAMILY}tail`), `${x(153)}${FAMILY}`);
  assert.equal(cut(`${x(154)}${FAMILY}`), x(154));
  assert.equal(cut(`${x(158)}${FAMILY}`), x(158));
});

test('a first part longer than the limit, and no text, give no row', () => {
  for (const value of [`a${'\u0301'.repeat(160)} end`, null, undefined, '']) assert.equal(cut(value), null, String(value));
});
