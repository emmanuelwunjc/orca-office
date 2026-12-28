// The page texts that depend on an old page, on two equal cards and on a finished chat.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildModel } from '../src/model.js';
import { page } from '../src/web/page.js';
import { cardLabel } from '../src/web/i18n.mjs';
import { NOW, CONFIG, agent, worktree, raw } from './fixtures/make.js';
import { plain } from './fixtures/rig.js';

const html = (input, lang) => page.fragment(buildModel(input, input.config, NOW), lang);
const names = (text) => [...text.matchAll(/role="dialog" aria-label="([^"]*)"/g)].map((m) => m[1]);
const builder = (id, over = {}) => agent({ orcaSessionId: id, taskTitle: '[Build] Add it', ...over });
const home = (over) => worktree([agent({ orcaSessionId: 'home-Keeper', paneKey: 'pane-Keeper', ...over })], { repo: 'home', bot: 'Keeper', botHome: true });
const never = { lastGoodAt: null, failed: true, data: null };
const old = { lastGoodAt: NOW - 3600000, failed: true, data: { ok: true, result: { items: [] } } };

test('a complete waiting list hides "or more" until the page is old; a list that is not complete shows it', () => {
  const zhOpen = '\u7b49\u5f85\u4f60\u5904\u7406\uff080';
  const zhMore = ' \u6216\u66f4\u591a';
  assert.ok(html(raw()).includes('Waits for you (0<span class="was"> or more</span>)'));
  assert.ok(html(raw(), 'zh').includes(`${zhOpen}<span class="was">${zhMore}</span>\uff09`));
  assert.ok(html(raw({ ps: { truncated: true } })).includes('Waits for you (0 or more)'));
  assert.ok(html(raw({ ps: { truncated: true } }), 'zh').includes(`${zhOpen}${zhMore}\uff09`));
  assert.match(page.css, /\.waits h2 \.was \{ display: none; \}/);
  assert.match(page.css, /#app\[data-old\] \.waits h2 \.was \{ display: inline; \}/);
});

test('cards with one task and project have different names, in the order of the desk keys', () => {
  const three = raw({ worktrees: [worktree([builder('c', { state: 'waiting' }), builder('a'), builder('b')])] });
  const name = 'Desk details: Add it, Lighthouse';
  assert.deepEqual(names(html(three)), [name, `${name} (2)`, `${name} (3)`]);
  const zh = '\u5de5\u4f4d\u8be6\u60c5\uff1aAdd it\uff0cLighthouse';
  assert.deepEqual(names(html(three, 'zh')), [zh, `${zh}\uff082\uff09`, `${zh}\uff083\uff09`]);
});

test('a project name that ends in "(2)" never makes two equal card names', () => {
  const config = { ...CONFIG, projects: { ...CONFIG.projects, 'second-repo': 'Lighthouse (2)' } };
  const second = (id) => worktree([builder(id)], { repo: 'second-repo' });
  for (const worktrees of [[worktree([builder('a'), builder('b')]), second('c')], [second('a'), worktree([builder('b'), builder('c')])]]) {
    const found = names(html(raw({ worktrees, config })));
    assert.equal(found.length, 3);
    assert.equal(new Set(found).size, 3, found.join(' | '));
  }
});

test('one period at the end of a task does not stand before the comma of the card name', () => {
  const [name] = names(html(raw({ worktrees: [worktree([builder('a', { taskTitle: 'Draw it.' })])] })));
  assert.equal(name, 'Desk details: Draw it, Lighthouse');
  assert.equal(cardLabel('\u753b\u56fe\u3002', 'P', 'zh'), '\u5de5\u4f4d\u8be6\u60c5\uff1a\u753b\u56fe\uff0cP');
  for (const task of ['Wait...', 'Wait..', '.', '\u3002', '\u753b\u56fe\u3002\u3002']) {
    assert.equal(cardLabel(task, 'P'), `Desk details: ${task}, P`, task);
  }
});

test('a finished chat with no current item list says why; a chat that is not finished does not change', () => {
  for (const [lang, stale, unknown] of [
    ['en', 'Item list not current', 'Work not known'],
    ['zh', '\u4efb\u52a1\u5217\u8868\u4e0d\u662f\u6700\u65b0', '\u5de5\u4f5c\u672a\u77e5'],
  ]) {
    for (const source of [never, old]) {
      const done = raw({ worktrees: [home({ state: 'done' })] });
      done.items.Keeper = source;
      const text = plain(html(done, lang));
      assert.equal(text.split(stale).length - 1, 2, `${lang}: the desk and the card`);
      assert.doesNotMatch(text, new RegExp(unknown), lang);
    }
    for (const state of ['working', 'waiting']) {
      const atWork = raw({ worktrees: [home({ state, taskTitle: '', conversationName: '' })] });
      atWork.items.Keeper = never;
      const text = plain(html(atWork, lang));
      assert.match(text, new RegExp(unknown), `${lang} ${state}`);
      assert.doesNotMatch(text, new RegExp(stale), `${lang} ${state}`);
    }
  }
});
