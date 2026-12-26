import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../src/render.js';
import { buildModel } from '../src/model.js';
import { NOW, MIN, agent, worktree, item, raw } from './fixtures/make.js';

const page = (input) => render(buildModel(input, input.config, NOW)).html;
const plain = (html) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const hhmm = (ms) => new Date(ms).toTimeString().slice(0, 5);
const never = { lastGoodAt: null, failed: true, data: null };

test('sections in order, closed department blocks, shape with a word', () => {
  const html = page(raw({ worktrees: [worktree([agent()], { bot: 'Checker' })], items: [item()] }));
  const text = plain(html);
  assert.match(text, /Waits for you \(1\).*Keeper.*Waits for you.*Title of the page.*Asked 12 min ago.*Projects.*Departments \(1\).*Review.*1 working.*Working.*Lighthouse.*Add the print layout\..*In work 41 min.*Data from/);
  assert.match(html, /<li class="wait red">/);
  assert.match(html, /<li class="desk green">/);
  assert.match(html, /<details data-key="Review"><summary>/);
  assert.doesNotMatch(html, /<details[^>]* open/);
  assert.match(html, /●<\/span> Working/);
  assert.ok(text.includes(`Data from ${hhmm(NOW)}`));
});

test('each state has its own shape and word', () => {
  const list = ['waiting', 'working', 'other'].map((state, i) => agent({ state, orcaSessionId: `s${i}` }));
  list.push(agent({ orcaSessionId: 'q', updatedAt: NOW - 30 * MIN }));
  const html = page(raw({ worktrees: [worktree(list)] }));
  for (const mark of ['■</span> Waits for you', '▲</span> Quiet', '●</span> Working', '○</span> Not known']) assert.ok(html.includes(mark), mark);
});

test('not known values have plain text', () => {
  const input = raw({ worktrees: [worktree([agent({ taskTitle: '', conversationName: '', stateStartedAt: undefined })], { repo: undefined })] });
  const text = plain(page(input));
  for (const words of ['Project not known', 'Task has no title', 'In work: not known', 'Progress not known']) assert.ok(text.includes(words), words);
});

test('item command fails, host omitted, computer unreachable, list cut: no plain zero', () => {
  const changes = [
    (r) => { r.items.Keeper = never; }, (r) => { r.agents.data.hostScope.omittedHostIds = ['runtime:one']; },
    (r) => { r.bots.data.unreachable = [{ name: 'Far desk' }]; }, (r) => { r.agents.data.truncated = true; }, (r) => { r.agents = never; },
  ];
  for (const change of changes) {
    const input = raw();
    change(input);
    const text = plain(page(input));
    assert.match(text, /Waits for you \(0 or more\) Projects.*Some data was not read\./);
    assert.doesNotMatch(text, /Waits for you \(0\)/);
  }
  const cut = raw();
  cut.agents.data.truncated = true;
  assert.match(plain(page(cut)), /Departments \(0 or more\) .*agents: list not complete/);
  assert.match(plain(page(raw())), /Waits for you \(0\) .*Departments \(0\) /);
});

test('the footer names each source that was not read or is old', () => {
  const input = raw();
  input.agents.failed = true;
  input.items.Keeper = never;
  input.bots.data.unreachable = [{ name: 'Far desk' }];
  const text = plain(page(input));
  for (const words of [`agents: Old data, from ${hhmm(NOW)}`, 'items:Keeper: Not read', 'Far desk is off. Its agents are not shown.', 'progress:Lighthouse: Not read']) assert.ok(text.includes(words), words);
  const empty = raw();
  empty.agents = never;
  empty.items = {};
  assert.match(plain(page(empty)), /Departments \(0 or more\).*Not read.*Data: Not read/);
  assert.equal(plain(page(input)).match(/Some data was not read/g).length, 1);
  assert.doesNotMatch(plain(page(raw())), /Some data was not read/);
});

test('"how long ago" does not show when not known', () => {
  for (const updatedAt of [undefined, NOW + MIN]) assert.doesNotMatch(plain(page(raw({ items: [item({ updatedAt })] }))), /ago/);
});

test('config error line', () => {
  assert.match(plain(page(raw({ config: { error: 'The config file is not valid.' } }))), /The config file is not valid\./);
});

test('projects: bar, state line, old', () => {
  const old = new Date(NOW - 25 * 60 * MIN);
  const html = page(raw({ progress: {
    Lighthouse: JSON.stringify({ goal: 'First release', done: 9, total: 20, updatedAt: new Date(NOW).toISOString() }),
    'Year Book': JSON.stringify({ state: 'Almost complete', updatedAt: old.toISOString() }),
  } }));
  assert.match(html, /9 of 20<\/span><\/p><progress value="9" max="20"/);
  assert.equal(html.match(/<progress/g).length, 1);
  assert.ok(plain(html).includes(`Year Book Almost complete Updated ${old.toDateString().slice(4)}, old.`));
  assert.ok(plain(html).includes(`First release. Updated ${hhmm(NOW)}.`));
});

test('all text from a command or a file is escaped, and no desk has a step line', () => {
  const evil = '<script>alert("x")</script>';
  const config = { ...raw().config, projects: { 'lighthouse-repo': evil }, departments: [evil], bots: { Checker: evil }, progress: [evil] };
  const html = page(raw({
    config,
    worktrees: [worktree([agent({ taskTitle: evil, orcaSessionId: evil })], { bot: 'Checker' })],
    items: [item({ question: { text: evil } })],
    ps: { hostScope: { omittedHostIds: [evil] } },
    progress: { [evil]: JSON.stringify({ state: evil.slice(0, 50), goal: evil, updatedAt: new Date(NOW).toISOString() }) },
  }));
  assert.doesNotMatch(html, /<script|\son\w+=|="[^"]*</i);
  assert.ok(html.includes('&lt;script&gt;'));
  assert.doesNotMatch(html, /step/i);
});

test('light colors with enough contrast, soft sizes', () => {
  const { css } = render(buildModel(raw(), raw().config, NOW));
  const vars = Object.fromEntries([...css.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
  const light = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const [hi, lo] = [light(vars[a]), light(vars[b])].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  for (const [a, b] of [['text', 'bg'], ['text', 'card'], ['text', 'red-bg'], ['soft', 'bg'], ['soft', 'card'], ['soft', 'red-bg'],
    ...['red', 'yellow', 'green', 'gray'].flatMap((c) => [[c, 'bg'], [c, `${c}-bg`]])]) assert.ok(ratio(a, b) >= 4.5, `${a} on ${b}`);
  for (const [a, b] of [['line', 'bg'], ['line', 'card'], ['bar', 'bg'], ['bar', 'card']]) assert.ok(ratio(a, b) >= 3, `${a} on ${b}`);
  assert.equal(css.match(/#[0-9a-f]{3,8}\b/g).length, Object.keys(vars).length, 'colors only in variables');
  assert.match(css, /color-scheme: light/);
  assert.match(css, /background: var\(--bg\);\s*color: var\(--text\)/);
  assert.doesNotMatch(css, /(?<!-)width:\s*\d+px|height:\s*\d+px|prefers-color-scheme/);
});

test('one line for each computer, by name, and a long text stops at two lines', () => {
  const input = raw({
    worktrees: [worktree([agent({ state: 'working', updatedAt: NOW - 24 * MIN })])],
    ps: { hostScope: { omittedHostIds: ['runtime:abc'], omittedHostSelectors: [{ hostId: 'runtime:abc', selector: '--environment Far desk' }] } },
  });
  input.items['Far desk'] = never;
  const html = page(input);
  const text = plain(html);
  assert.ok(text.includes('Far desk is not read. Its agents are not shown.'));
  assert.doesNotMatch(text, /runtime:abc/);
  assert.ok(text.includes('items:Far desk: Not read'), 'a failed item read keeps its own line also when a computer has the same name');
  assert.ok(text.includes('No report for 24 min.'));
  assert.match(plain(page(raw({ items: [item()] }))), /Asked 12 min ago Projects/, 'the name of the card is not said two times');
  assert.match(render(buildModel(raw(), raw().config, NOW)).css, /\.clamp \{[^}]*-webkit-line-clamp: 2/);
  assert.match(html, /<p class="clamp">Add the print layout\./);
  assert.doesNotMatch(html, /step/i);
});

test('a second computer with old data or a cut list shows its line in the sidebar footer', () => {
  const input = raw({
    ps: { hostScope: { hostIds: ['local'], omittedHostIds: ['h2'], omittedHostSelectors: [{ hostId: 'h2', selector: "--environment 'Sam'\\''s Mac'" }] } },
    hosts: { "Sam's Mac": { lastGoodAt: NOW - 2 * MIN, failed: true, data: { worktrees: [], truncated: false, hostScope: { hostIds: ['local'], omittedHostIds: [] } } } },
  });
  const text = plain(page(input));
  assert.ok(text.includes(`Sam&#39;s Mac: Old data, from ${hhmm(NOW - 2 * MIN)}`));
});
