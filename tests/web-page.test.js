import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildModel } from '../src/model.js';
import { page, splitTitle } from '../src/web/page.js';
import { dog, dogCss } from '../src/web/dog.mjs';
import { line, noReply, send } from '../src/web/client.js';
import { INTERVALS } from '../src/collect.js';
import { NOW, MIN, CONFIG, agent, worktree, item, raw } from './fixtures/make.js';

const model = (input) => buildModel(input, input.config, NOW);
const html = (input) => page.fragment(model(input));
const plain = (text) => text.replace(/<\/?bdi>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const keys = (text) => [...text.matchAll(/class="desk \w+" data-key="([^"]*)"/g)].map((m) => m[1]);
const many = (count) => raw({ worktrees: [worktree(Array.from({ length: count }, (_, i) => agent({ orcaSessionId: `s${i}` })))] });
const never = { lastGoodAt: null, failed: true, data: null };

const TITLES = [
  ['K62 round 2: check only the fix', 'Check only the fix', 'K62, round 2'],
  ['K39a: check two licenses', 'Check two licenses', 'K39a'],
  ['#12: fix the date', 'Fix the date', '#12'],
  ['PR 34 - add a print view', 'Add a print view', 'PR 34'],
  ['KZ500: check the disk', 'KZ500: check the disk', ''],
  ['V3: export of reports', 'V3: export of reports', ''],
  ['K62 check only the fix', 'K62 check only the fix', ''],
  ['K62.1: notes', 'K62.1: notes', ''],
  ['Check K62: the fix', 'Check K62: the fix', ''],
  ['K62:', 'K62:', ''],
];
for (const [title, task, small] of TITLES) {
  test(`title: ${title}`, () => {
    const out = splitTitle(title, ['K']);
    assert.deepEqual([out.task, out.tags.join(', ')], [task, small]);
  });
}

test('title: no ticketPrefixes means no letter codes; the other codes take any case', () => {
  assert.deepEqual(splitTitle('K62: x'), { task: 'K62: x', tags: [] });
  assert.deepEqual(splitTitle('k62: x', ['K']), { task: 'k62: x', tags: [] });
  assert.deepEqual(splitTitle('Ticket 7, add it', []), { task: 'Add it', tags: ['Ticket 7'] });
  assert.deepEqual(splitTitle('issue 8-b: go', []), { task: 'Go', tags: ['issue 8-b'] });
  assert.deepEqual(splitTitle('a.b9: x', ['a.b']), { task: 'X', tags: ['a.b9'] });
});

test('the model carries ticketPrefixes to the page', () => {
  const input = raw({ worktrees: [worktree([agent({ taskTitle: 'K5: draw the map' })])], config: { ...CONFIG, ticketPrefixes: ['K'] } });
  const text = html(input);
  assert.match(text, /class="task"><bdi>Draw the map<\/bdi>/);
  assert.match(text, /class="project"><bdi>Lighthouse<\/bdi>, <bdi>K5<\/bdi>/);
});

test('a desk per agent: a session id one time, nine places per room, waiting first', () => {
  const many30 = html(many(30));
  assert.equal(keys(many30).length, 30);
  assert.equal(new Set(keys(many30)).size, 30);
  assert.equal(many30.match(/class="room"/g).length, 4);
  assert.equal(many30.match(/class="cell free"/g).length, 6);
  assert.match(many30, /data-view="many"/);
  const twice = raw({ worktrees: [worktree([agent(), agent({ state: 'waiting' })])] });
  assert.deepEqual(keys(html(twice)), ['session-1']);
  assert.match(html(twice), /class="desk red"/);
  const mixed = raw({ worktrees: [worktree([agent({ orcaSessionId: 'a' }), agent({ orcaSessionId: 'b', state: 'waiting' })])] });
  assert.deepEqual(keys(html(mixed)), ['b', 'a']);
  assert.match(html(mixed), /data-view="one"/);
});

test('each part and each of its children has a key, for the update in place', () => {
  const text = html(raw({ worktrees: [worktree([agent()])], items: [item()] }));
  for (const part of ['head', 'count', 'waits', 'projects', 'details', 'rooms']) assert.ok(text.includes(`data-from="${part}"`), part);
  for (const [, child] of text.matchAll(/data-from="\w+">(<\w+[^>]*>)/g)) assert.match(child, /data-key="/);
});

test('the desk shows department, state mark and word, project; the details show "last request"', () => {
  const home = raw({ worktrees: [worktree([agent({ taskTitle: '', botLatestRequest: { text: 'Print the list.' } })], { bot: 'Keeper', botHome: true })] });
  const text = plain(html(home));
  assert.match(text, /● Works .*Leads .*Print the list\./);
  assert.match(text, /Last request/);
  assert.doesNotMatch(plain(html(many(1))), /Last request/);
  const lead = raw({ worktrees: [worktree([agent()], { bot: 'Keeper', botHome: true })], items: [1, 2].map((n) => item({ uid: `u${n}`, status: 'in_progress', title: `Task ${n}`, chat: { id: 'session-1' }, updatedAt: n })) });
  assert.match(plain(html(lead)), /Task 2 .*Keeper, \+1 more/);
});

test('a worker with no title has plain words', () => {
  const text = plain(html(raw({ worktrees: [worktree([agent({ taskTitle: '', conversationName: '' })], { repo: undefined })] })));
  assert.match(text, /Task has no title\..*Project not known/);
});

test('no data yet: never zero agents and no room', () => {
  const input = raw();
  input.agents = never;
  const text = html(input);
  assert.match(plain(text), /No data yet/);
  assert.doesNotMatch(plain(text), /\b0 agents/);
  assert.doesNotMatch(text, /class="room"/);
  assert.match(text, /data-at=""/);
  assert.match(plain(html(raw())), /0 agents/);
  assert.match(html(raw()), new RegExp(`data-at="${NOW}"`));
});

test('the page says what was not read, and a list that is not complete', () => {
  const input = raw();
  input.items.Keeper = never;
  input.bots.data.unreachable = [{ name: 'Far desk' }];
  const text = plain(html(input));
  assert.match(text, /<?Far desk is off/);
  assert.match(text, /items:Keeper: Not read/);
  assert.match(text, /Waits for you \(0 or more\)/);
  assert.match(plain(html(raw({ config: { error: 'The config file is not valid.' } }))), /The config file is not valid\./);
});

test('outside text is escaped and inside <bdi>', () => {
  const evil = '<script>x</script>';
  const input = raw({
    config: { ...CONFIG, projects: { 'lighthouse-repo': evil }, bots: { Checker: evil }, departments: [evil], progress: [evil] },
    worktrees: [worktree([agent({ taskTitle: evil, orcaSessionId: '"><x' })], { bot: 'Checker' })],
    items: [item({ title: evil })],
    ps: { hostScope: { omittedHostIds: ['id'], omittedHostSelectors: [{ hostId: 'id', selector: evil }] } },
    progress: { [evil]: JSON.stringify({ state: evil, goal: evil, updatedAt: new Date(NOW).toISOString() }) },
  });
  const text = html(input);
  assert.doesNotMatch(text, /<script|<x|\son\w+=|style=/i);
  assert.ok(text.includes('<bdi>&lt;script&gt;x&lt;/script&gt;</bdi>'));
  assert.ok(text.match(/<bdi>&lt;script&gt;/g).length >= 6);
  assert.equal(text.replace(/<bdi>.*?<\/bdi>/g, '').replace(/="[^"]*"/g, '').includes('&lt;script'), false, 'each one is inside <bdi>');
});

test('the figure has no style element, no style attribute and no id; its CSS is served one time', () => {
  for (const state of ['green', 'yellow', 'red', 'gray']) {
    assert.match(dog(state), /^<svg class="dog" viewBox="0 0 200 112"/);
    assert.doesNotMatch(dog(state), /<style|style=|\sid=/);
  }
  assert.equal(dog('free'), '');
  assert.equal(dog('other'), '');
  assert.equal(page.css.split(dogCss).length, 2);
});

test('the shell holds no data; the CSS is light only, with colors in tokens and enough contrast', () => {
  assert.match(page.shell, /<script type="module" src="\/app\.js">/);
  assert.match(page.shell, new RegExp(`data-every="${INTERVALS.agents + 1000}"`));
  assert.doesNotMatch(page.shell, /style=|<style/);
  const css = readFileSync(new URL('../src/web/style.css', import.meta.url), 'utf8');
  assert.match(css, /color-scheme: light/);
  assert.doesNotMatch(css, /prefers-color-scheme|(?<![-\w])(width|height):\s*\d+px/);
  const tokens = Object.fromEntries([...css.matchAll(/--([\w-]+):\s*oklch\(([^)]*)\)/g)].map((m) => [m[1], m[2]]));
  assert.equal(css.match(/oklch\(|#[0-9a-f]{3,8}\b|rgb\(|hsl\(/g).length, Object.keys(tokens).length, 'colors only in tokens');
  const light = (name) => {
    assert.ok(tokens[name], `${name} is a token`);
    const [L, C, H] = tokens[name].split(/[\s/]+/).map((v) => parseFloat(v) / (v.endsWith('%') ? 100 : 1));
    const a = C * Math.cos((H * Math.PI) / 180);
    const b = C * Math.sin((H * Math.PI) / 180);
    const [l, m, s] = [[0.3963377774, 0.2158037573], [-0.1055613458, -0.0638541728], [-0.0894841775, -1.291485548]]
      .map(([x, y]) => (L + x * a + y * b) ** 3);
    const clip = (v) => Math.min(1, Math.max(0, v));
    return 0.2126 * clip(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)
      + 0.7152 * clip(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)
      + 0.0722 * clip(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
  };
  const ratio = (a, b) => { const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  const check = (text, background, least) => {
    const found = ratio(`color-${text}`, `color-${background}`);
    assert.ok(found >= least, `${text} on ${background}: ${found.toFixed(2)}, the minimum is ${least}`);
  };
  // Text goes only on these backgrounds. It never goes on wall, wood, tone, metal or hall.
  const texts = ['ink', 'soft', 'line', 'red', 'green', 'yellow', 'gray'];
  const backgrounds = ['paper', 'paper-2', 'rug', 'desk', 'backwall', 'surface', 'red-bg', 'yellow-bg', 'green-bg', 'gray-bg'];
  for (const text of texts) for (const background of backgrounds) check(text, background, 4.5);
  check('on-alert', 'red', 4.5);
  // These marks carry information without text. wood-dark is the outline of the progress bar.
  for (const mark of ['accent', 'red', 'wood-dark']) check(mark, 'paper', 3);
  assert.match(css, /progress \{[^}]*border: var\(--hair\) solid var\(--color-wood-dark\)/);
});

test('the dog takes each color from a token in style.css', () => {
  const css = readFileSync(new URL('../src/web/style.css', import.meta.url), 'utf8');
  assert.doesNotMatch(dogCss, /oklch\(|#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/);
  const used = [...dogCss.matchAll(/var\(--(color-[\w-]+)\)/g)].map((m) => m[1]);
  assert.ok(used.length > 0, 'the dog uses color tokens');
  for (const name of used) assert.ok(css.includes(`--${name}:`), `${name} is a token`);
});

test('the browser line says what failed and the time of the last good data', () => {
  const at = new Date(NOW).toTimeString().slice(0, 5);
  const every = 16000;
  const say = (state, now = NOW) => line(state, now, every);
  const good = { answeredAt: NOW, dataAt: NOW, failure: null };
  assert.equal(say(good), null);
  assert.equal(say({ failure: null, answeredAt: null, dataAt: null }), 'Reading.');
  assert.equal(say({ ...good, failure: 'refused' }), `Open your bookmark with the key. Last good data: ${at}.`);
  assert.equal(say({ failure: 'refused', answeredAt: null, dataAt: null }), 'Open your bookmark with the key.');
  assert.equal(say({ ...good, failure: 'unreached' }), `The server does not answer. Last good data: ${at}.`);
  assert.equal(say({ ...good, failure: 'error' }), `The server gave an error. Last good data: ${at}.`);
  assert.equal(say({ ...good, failure: 'agents' }), `The agent read failed. Last good data: ${at}.`);
  assert.equal(say({ failure: 'agents', answeredAt: NOW, dataAt: null }), 'The agent read failed. No data yet.');
  assert.equal(say(good, NOW + 3 * every - 1), null);
  assert.equal(say(good, NOW + 3 * every), `No new answer from the server. Last good data: ${at}.`, 'after sleep');
  assert.match(say(good, NOW - MIN), /No new answer/);
  const tomorrow = say({ ...good, failure: 'unreached' }, NOW + 86400000);
  assert.ok(tomorrow.includes(`Last good data: ${new Date(NOW).toDateString().slice(4)}, ${at}.`), tomorrow);
});

test('the browser sends the key from the address, and only printable text', () => {
  assert.deepEqual(send('#abc123'), { 'x-office-key': 'abc123' });
  for (const hash of ['', '#', '#ké', '# a']) assert.deepEqual(send(hash), {}, hash);
  const text = readFileSync(new URL('../src/web/client.js', import.meta.url), 'utf8');
  assert.doesNotMatch(text, /location\.(hash|href|search)\s*=|location\.(assign|replace)|pushState|replaceState\([^)]*,[^)]*,/);
});

test('a slow first build keeps "Reading."; a server that does not answer is still named', () => {
  const start = { answeredAt: null, dataAt: null, failure: null };
  const say = (state) => line(state, NOW, 16000);
  const limit = new DOMException('the time limit', 'TimeoutError');
  const refused = new TypeError('Failed to fetch');
  const slow = noReply(start, limit);
  assert.equal(say(slow), 'Reading.');
  assert.equal(say(noReply(slow, limit)), 'The server does not answer. No data yet.', 'two time limits');
  assert.equal(say(noReply(start, refused)), 'The server does not answer. No data yet.');
  assert.equal(say(noReply(slow, refused)), 'The server does not answer. No data yet.');
  const answered = { answeredAt: NOW, dataAt: NOW, failure: null };
  assert.match(say(noReply(answered, limit)), /^The server does not answer\. Last good data/);
});
