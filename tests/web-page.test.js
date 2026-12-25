import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildModel } from '../src/model.js';
import { page, splitTitle } from '../src/web/page.js';
import { dog, dogCss } from '../src/web/dog.mjs';
import { line, noReply, send } from '../src/web/client.js';
import { INTERVALS } from '../src/collect.js';
import { NOW, MIN, CONFIG, NOT_READ, agent, worktree, item, raw } from './fixtures/make.js';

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
  assert.match(text, /class="sr">, <bdi>Lighthouse<\/bdi>, <bdi>K5<\/bdi></);
});

const roomsOf = (text) => [...text.matchAll(/<section class="room([^"]*)" data-key="room:([^"]*?):\w+"/g)].map((m) => [m[2], m[1].trim()]);
const roomText = (text, name) => plain(text.split(/(?=<section )/).find((part) => part.includes(`data-key="room:${name}:`))?.split('</section>')[0] ?? '');
const builders = (count, over = {}) => Array.from({ length: count }, (_, i) => agent({ orcaSessionId: `s${i}`, taskTitle: '[Build] Add it', ...over }));
const office = (agents, over = {}) => raw({ worktrees: [worktree(agents)], ...over });

test('a desk per agent: a session id one time, waiting first', () => {
  const many30 = html(many(30));
  assert.equal(keys(many30).length, 30);
  assert.equal(new Set(keys(many30)).size, 30);
  const twice = raw({ worktrees: [worktree([agent(), agent({ state: 'waiting' })])] });
  assert.deepEqual(keys(html(twice)), ['session-1']);
  assert.match(html(twice), /class="desk red"/);
  const mixed = raw({ worktrees: [worktree([agent({ orcaSessionId: 'a' }), agent({ orcaSessionId: 'b', state: 'waiting' })])] });
  assert.deepEqual(keys(html(mixed)), ['b', 'a']);
});

test('rooms: a wide Leads room, then open rooms in list order, then closed rooms; "Not sure" only with a desk', () => {
  const lead = worktree([agent({ orcaSessionId: 'lead' })], { bot: 'Keeper', botHome: true });
  const work = worktree([agent({ orcaSessionId: 'q', taskTitle: '[QA] Test it' }), ...builders(1)]);
  const text = html(raw({ worktrees: [lead, work] }));
  assert.deepEqual(roomsOf(text), [['Leads', 'lead'], ['Build', ''], ['QA', ''], ['Review', 'empty'], ['Security', 'empty'], ['Release', 'empty']]);
  assert.match(roomText(text, 'Review'), /Review Closed/);
  assert.match(roomText(text, 'Build'), /Build Make the parts/);
  const unsure = html(raw({ worktrees: [worktree([agent()])] }));
  assert.deepEqual(roomsOf(unsure).filter(([name]) => name === 'Not sure'), [['Not sure', '']]);
  assert.doesNotMatch(html(office(builders(1))), /room:Not sure/);
});

test('all lead chats done: the Leads room stays open with no desk, never "Closed"', () => {
  const done = worktree([agent({ state: 'done' })], { bot: 'Keeper', botHome: true });
  const text = html(raw({ worktrees: [done] }));
  assert.deepEqual(roomsOf(text)[0], ['Leads', 'lead']);
  assert.doesNotMatch(roomText(text, 'Leads'), /Closed|Not known/);
  assert.equal(keys(text).length, 0);
});

test('a partial or failed read: an empty room says "Not known", never "Closed", and there is no count', () => {
  const partial = office(builders(2), { ps: { truncated: true } });
  const failed = office(builders(2));
  failed.agents = { ...failed.agents, failed: true };
  for (const input of [partial, failed]) {
    const text = html(input);
    assert.match(roomText(text, 'Review'), /Review Not known/);
    assert.doesNotMatch(plain(text), /Closed|\d+ agents?\b/);
    assert.doesNotMatch(text, /data-key="tally"/);
    assert.match(plain(text), /Waits for you \(0 or more\)/);
  }
  const none = html(raw({ ps: { truncated: true } }));
  assert.match(roomText(none, 'Leads'), /Not known/);
});

test('the header counts each state; the counts hide when the page is old', () => {
  const text = html(office([...builders(2), agent({ orcaSessionId: 'w', state: 'waiting' })]));
  assert.match(plain(text), /3 agents\. . 1 Waits . 0 Quiet . 0 Not known . 2 Works/);
  assert.match(page.css, /#app\[data-old\] \.tally \{ display: none; \}/);
});

test('an old page: no room says "Closed" and the header claims no agent count', () => {
  const text = html(office(builders(1)));
  assert.ok(text.includes('<span class="now">Closed</span><span class="was">Not known</span>'));
  assert.match(page.css, /\.mark\.was, \.sign \.was \{ display: none; \}/);
  assert.match(page.css, /#app\[data-old\] \.sign \.now, #app\[data-old\] \[data-key="agents"\] \{ display: none; \}/);
  assert.match(page.css, /#app\[data-old\] \.sign \.was \{ display: inline; \}/);
});

test('a department that is a number does not stop the page', () => {
  assert.doesNotThrow(() => html(office(builders(1), { config: { ...CONFIG, departments: [7] } })));
});

test('the window shows day from 07:00 to 19:00 local, at the time of the data', () => {
  const at = (hour, minute) => page.fragment({ ...model(office(builders(1))), readAt: new Date(2026, 0, 15, hour, minute).getTime() });
  assert.match(at(6, 59), /aria-label="Night"/);
  assert.match(at(7, 0), /aria-label="Day"/);
  assert.match(at(18, 59), /aria-label="Day"/);
  assert.match(at(19, 0), /aria-label="Night"/);
});

test('a title longer than 40 characters is the only one that the desk can cut', () => {
  const titled = (title) => html(office([agent({ taskTitle: title })]));
  assert.match(titled('x'.repeat(40)), /class="task"><bdi>/);
  assert.match(titled('x'.repeat(41)), /class="task long"><bdi>/);
  assert.match(page.css, /\.task\.long \{[^}]*line-clamp: 3/);
});

test('a desk says state, department, title and project; a Leads desk shows its name', () => {
  const desk = (text) => plain(text.match(/<button [^>]*class="desk[^>]*>.*?<\/button>/s)[0]);
  assert.match(desk(html(office(builders(1)))), /Works .*, Build .*Add it .*, Lighthouse/);
  const lead = raw({ worktrees: [worktree([agent()], { bot: 'Keeper', botHome: true })] });
  assert.match(html(lead), /class="name"><span class="sr">, <\/span><bdi>Keeper<\/bdi>/);
});

test('furniture: a larger piece with 20 agents or fewer; an unknown department gets a shelf', () => {
  assert.match(html(office(builders(20))), /class="piece"/);
  assert.doesNotMatch(html(office(builders(21))), /class="piece"/);
  const odd = html(raw({ config: { ...CONFIG, departments: ['Zebra'] } }));
  assert.match(odd, /data-prop="shelf"/);
  assert.match(html(raw({ worktrees: [worktree([agent()], { bot: 'Keeper', botHome: true })] })), /data-prop="table"/);
});

test('each department has a line color by its place in the list, with 3:1 on the floor', () => {
  const names = ['Leads', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];
  const text = html(raw({ config: { ...CONFIG, departments: names } }));
  const hues = [...text.matchAll(/data-key="room:[^"]*:(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(hues, ['0', '1', '2', '3', '4', '5', '6', '7', '8', '0']);
  assert.match(html(raw({ worktrees: [worktree([agent()])] })), /data-key="room:Not sure:none" data-hue="none"/);
  [280, 65, 25, 200, 110, 145, 235, 330, 170].forEach((hue, i) => assert.ok(page.css.includes(`--color-dept-${i}: oklch(60% .065 ${hue});`), `hue ${hue}`));
  assert.match(page.css, /--color-dept-none: oklch\(60% 0 0\);/);
  assert.match(page.css, /--dog: 1\.5rem;/);
  assert.match(page.css, /--desk: 6\.875rem;/);
});

test('each part and each of its children has a key, for the update in place', () => {
  const text = html(raw({ worktrees: [worktree([agent()])], items: [item()] }));
  for (const part of ['head', 'count', 'waits', 'projects', 'window', 'details', 'rooms']) assert.ok(text.includes(`data-from="${part}"`), part);
  for (const [, child] of text.matchAll(/data-from="\w+">(<\w+[^>]*>)/g)) assert.match(child, /data-key="/);
});

test('the desk shows department, state mark and word, project; the details show "last request"', () => {
  const home = raw({ worktrees: [worktree([agent({ taskTitle: '', botLatestRequest: { text: 'Print the list.' } })], { bot: 'Keeper', botHome: true })] });
  const text = plain(html(home));
  assert.match(text, /● Works .*Leads .*Print the list\./);
  assert.match(text, /Last request/);
  assert.doesNotMatch(plain(html(many(1))), /Last request/);
  const lead = raw({ worktrees: [worktree([agent()], { bot: 'Keeper', botHome: true })], items: [1, 2].map((n) => item({ uid: `u${n}`, status: 'in_progress', title: `Task ${n}`, chat: { id: 'session-1' }, updatedAt: n })) });
  assert.match(plain(html(lead)), /Task 2 .*Needs you or in progress: 2 .*Keeper/);
  const other = raw({ worktrees: [worktree([agent()], { bot: 'Checker', botHome: true })], bots: ['Checker'], items: [1, 2].map((n) => item({ uid: `u${n}`, status: 'in_progress', title: `Task ${n}`, chat: { id: 'session-1' }, updatedAt: n })) });
  assert.match(plain(html(other)), /Task 2 .*1 more in progress/);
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
  for (const dept of ['0', '1', '2', '3', '4', '5', '6', '7', '8', 'none']) check(`dept-${dept}`, 'paper-2', 3);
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

test('one card for each desk: a manual popover with a close button, a key on each part and no live region', () => {
  const text = html(office([agent({ orcaSessionId: 'b', stateStartedAt: NOW - 5 * MIN }), agent({ orcaSessionId: 'a' })]));
  const cards = text.split('data-from="details">')[1].split('<div data-from="rooms">')[0];
  assert.deepEqual([...cards.matchAll(/<div class="card detail \w+" popover="manual" role="dialog" aria-label="Desk details: [^"]+" data-key="(\w+)">/g)].map((m) => m[1]), ['a', 'b'], 'the order does not follow the state, so an update does not move a card');
  for (const part of ['head', 'close', 'task', 'department', 'work']) assert.ok(cards.includes(`data-key="${part}"`), part);
  assert.match(cards, /<button type="button" class="close" data-key="close">Close<\/button>/);
  assert.match(cards, /<p class="meta" data-key="work">In work \d+ min<\/p>/);
  assert.doesNotMatch(cards + page.shell.split('id="cards"')[1], /aria-live|role="(status|alert|log)"/);
});

test('the shell has the card part and the line, and no side panel; the card has no motion', () => {
  assert.match(page.shell, /<div id="cards" data-part="details"><\/div>/);
  assert.match(page.shell, /<svg id="tie" aria-hidden="true"/);
  assert.doesNotMatch(page.shell, /<aside|aria-live/);
  assert.match(page.css, /\.card\[data-sheet\] \{/);
  const style = readFileSync(new URL('../src/web/style.css', import.meta.url), 'utf8');
  assert.doesNotMatch(style, /transition|animation/);
});

test('each card has its own name, from its task and project', () => {
  const text = html(office([agent({ orcaSessionId: 'a', taskTitle: 'Draw the map' }), agent({ orcaSessionId: 'b', taskTitle: 'Test "it"' })]));
  assert.deepEqual([...text.matchAll(/role="dialog" aria-label="([^"]*)"/g)].map((m) => m[1]),
    ['Desk details: Draw the map, Lighthouse', 'Desk details: Test &quot;it&quot;, Lighthouse']);
});

const home = (over, bot = 'Keeper') => worktree([agent({ orcaSessionId: `home-${bot}`, paneKey: `pane-${bot}`, ...over })], { repo: 'home', bot, botHome: true });
const card = (text, key) => plain(text.split('data-from="details">')[1].split('<div data-from="rooms">')[0].split(/(?=<div class="card )/).find((part) => part.includes(`data-key="${key}"`)));

test('card rows of a lead and of a worker', () => {
  const work = worktree([agent({ orcaSessionId: 'w', parentPaneKey: 'pane-Keeper', taskTitle: '[Build] Add it' })], { bot: 'Keeper' });
  const text = html(raw({ worktrees: [home(), work], items: [item(), item({ uid: 'b', status: 'in_progress', chat: { id: 'home-Keeper' } }), item({ uid: 'c', status: 'in_progress', chat: { id: 'home-Keeper' } })] }));
  const lead = card(text, 'home-Keeper');
  assert.match(lead, /Leads, bot home chat .*Agents now: 1 .*Needs you or in progress: 3 .*Last step: Edit .*Last report: 2 min ago .*Last words: The map has a new layer\./);
  assert.doesNotMatch(lead, /more in progress|Job from/);
  assert.match(card(text, 'w'), /Build, word in the start text .*Job from Keeper, from its home chat .*Last step: Edit/);
  assert.doesNotMatch(card(text, 'w'), /Agents now|Needs you or in progress/);
  assert.match(plain(text.match(/<button [^>]*data-key="home-Keeper".*?<\/button>/s)[0]).trim(), /Keeper .*1 agent$/);
});

test('a missing tool, message, report time or bot gives no row', () => {
  const text = html(office([agent({ orcaSessionId: 'a', toolName: null, lastAssistantMessage: undefined, updatedAt: undefined })]));
  assert.doesNotMatch(card(text, 'a'), /Last step|Last report|Last words|Job from/);
});

test('last words are escaped', () => {
  const text = html(office([agent({ lastAssistantMessage: '<img src=x>', toolName: '<i>' })]));
  assert.doesNotMatch(text, /<img|<i>/);
  assert.ok(text.includes('<bdi>&lt;img src=x&gt;</bdi>'));
});

test('last words: no Markdown marks, and the text is escaped after removal', () => {
  const text = html(office([agent({ orcaSessionId: 'a', lastAssistantMessage: '## **<img src=x>** `<i>`' })]));
  assert.doesNotMatch(text, /<img|<i>/);
  assert.match(card(text, 'a'), /Last words: &lt;img src=x&gt; &lt;i&gt;/);
});

test('a done home desk: "Chat done" and "Chat finished", never "Not known" or "In work"', () => {
  const text = html(raw({ worktrees: [home({ state: 'done', updatedAt: undefined, stateStartedAt: undefined })], items: [item()] }));
  assert.deepEqual(keys(text), ['home-Keeper']);
  assert.match(card(text, 'home-Keeper'), /Chat done .*Chat finished/);
  assert.match(plain(text.match(/<button [^>]*data-key="home-Keeper".*?<\/button>/s)[0]), /✓ Chat done /);
  assert.doesNotMatch(card(text, 'home-Keeper'), /Not known|not known|In work/);
  assert.match(plain(text), /0 agents\./);
  assert.match(page.css, /#app\[data-old\] :is\(\.desk, \.detail\):not\(\.red, \.done\) \.mark/);
});

test('quiet corner: in the open Leads room, "Not known" only with no home chat', () => {
  const text = html(raw({ worktrees: [home({ state: 'done' })], bots: ['Keeper', 'Baker'] }));
  assert.deepEqual(roomsOf(text)[0], ['Leads', 'lead']);
  assert.doesNotMatch(text.match(/data-key="room:Leads[^>]*>/)[0] + roomText(text, 'Leads'), /Closed/);
  const items = [...text.matchAll(/<li data-key="quiet:(\w+)"[^>]*>(.*?)<\/li>/gs)].map((m) => [m[1], plain(m[2]).trim()]);
  assert.deepEqual(items.map(([bot, words]) => [bot, /Not known/.test(words)]), [['Keeper', false], ['Baker', true]]);
  assert.match(text, /class="dog"/);
  assert.equal(keys(text).length, 0);
});

test('coffee corner next to the Leads room, only with a finished worker', () => {
  const done = Array.from({ length: 5 }, (_, i) => agent({ orcaSessionId: `d${i}`, state: 'done', stateStartedAt: NOW - (i + 1) * MIN, taskTitle: `[QA] Task ${i}` }));
  const text = html(office(done));
  const coffee = plain(text.match(/<section class="coffee".*?<\/section>/s)[0]);
  assert.match(coffee, /Coffee corner .*5 done in the last hour .*Task 0 .*Task 1 .*Task 2 .*and 2 more/);
  assert.doesNotMatch(coffee, /Task 3|\[QA\]/);
  assert.doesNotMatch(html(office(builders(1))), /class="coffee"/);
});

test('an old page hides the lead count, the quiet corner and the coffee corner', () => {
  assert.match(page.css, /#app\[data-old\] :is\(\.crew, \.corner, \.coffee\) \{ display: none; \}/);
});

test('the corner item of a bot can take the focus of its desk', () => {
  const text = html(raw({ worktrees: [home({ state: 'done' })], bots: ['Keeper', 'Baker'] }));
  assert.match(text, /<li data-key="quiet:Keeper" data-desks="home-Keeper" tabindex="-1">/);
  assert.match(text, /<li data-key="quiet:Baker" data-desks="" tabindex="-1">/);
  assert.match(page.js, /data-desks~=/);
  assert.match(page.css, /\.corner li:focus-visible \{/);
});

test('an old page hides the item count and the age of the last report', () => {
  assert.match(page.css, /#app\[data-old\] \.card :is\(\[data-key="items"\], \[data-key="report"\]\) \{ display: none; \}/);
});

test('one computer not read: each count and the quiet corner say "on this computer"', () => {
  const baker = (ids, state) => worktree(ids.map((id) => agent({ orcaSessionId: id, state, taskTitle: 'Draw it' })), { bot: 'Baker' });
  const floor = (workers, ps = NOT_READ) => html(raw({ worktrees: [home({ state: 'done' }), home({}, 'Baker'), ...workers], bots: ['Keeper', 'Baker'], ps }));
  const lead = (text) => plain(text.match(/<button [^>]*data-key="home-Baker".*?<\/button>/s)[0]).trim();
  const text = floor([baker(['w1', 'w2'], 'working'), baker(['d'], 'done')]);
  assert.match(plain(text), /3 agents on this computer\. /);
  assert.match(lead(text), /2 agents on this computer$/);
  assert.match(card(text, 'home-Baker'), /Agents now: 2 on this computer /);
  assert.match(plain(text.match(/<section class="coffee".*?<\/section>/s)[0]), /1 done in the last hour on this computer /);
  assert.match(plain(text.match(/<li data-key="quiet:Keeper".*?<\/li>/s)[0]), /Keeper On this computer/);
  assert.match(plain(text), /Waits for you \(0 or more\)/);
  assert.doesNotMatch(text, /Closed|class="tally"/);
  const one = floor([baker(['w1'], 'working')]);
  assert.match(lead(one), /1 agent on this computer$/);
  assert.match(card(one, 'home-Baker'), /Agents now: 1 on this computer /);
  const all = floor([baker(['w1', 'w2'], 'working'), baker(['d'], 'done')], {});
  assert.doesNotMatch(plain(all), /this computer/i, 'with all computers read, no text changes');
  assert.match(plain(all), /3 agents\. .*1 done in the last hour /);
});

test('one computer not read: the name of the computer and of a quiet bot are escaped', () => {
  const ps = { hostScope: { ...NOT_READ.hostScope, omittedHostSelectors: [{ hostId: 'host-2', selector: '--environment <i>pc</i>' }] } };
  const text = html(raw({ worktrees: [], bots: ['<u>Keeper</u>'], ps }));
  assert.doesNotMatch(text, /<i>|<u>/);
  assert.match(plain(text), /&lt;i&gt;pc&lt;\/i&gt; is not read.*&lt;u&gt;Keeper&lt;\/u&gt; On this computer/);
});
