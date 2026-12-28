import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildModel } from '../src/model.js';
import { render } from '../src/render.js';
import { page } from '../src/web/page.js';
import { NOW, MIN, OTHER, NOT_READ, PAIRED_BOT, OTHER_WORKTREES, agent, worktree, item, raw } from './fixtures/make.js';

const build = (input, at = NOW) => buildModel(input, input.config, at);
const desks = (model) => model.departments.flatMap((d) => d.desks.map((desk) => ({ ...desk, department: d.name })));
const hostRows = (model) => model.sources.filter((s) => s.name.startsWith('host:'));
const home = (over, bot = 'Keeper') => worktree([agent({ orcaSessionId: `home-${bot}`, paneKey: `pane-${bot}`, ...over })], { repo: 'home', bot, botHome: true });
const crew = (states, bot = 'Keeper') => worktree(states.map((state, i) => agent({ orcaSessionId: `${bot}-${i}`, state })), { bot });
const plain = (text) => text.replace(/<span class="was">[^<]*<\/span>/g, '').replace(/<\/?bdi>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const hhmm = (ms) => new Date(ms).toTimeString().slice(0, 5);
const never = { lastGoodAt: null, failed: true, data: null };

test('two computers that answer: desks of both show, no "not read" line, waiting has no "or more"', () => {
  const input = raw({ worktrees: [home(), crew(['working'])], bots: ['Keeper', PAIRED_BOT], ps: NOT_READ, hosts: { [OTHER]: OTHER_WORKTREES } });
  const model = build(input);
  assert.deepEqual([model.waitingComplete, model.departmentsComplete, model.partial], [true, true, false]);
  assert.deepEqual(hostRows(model), [{ name: `host:${OTHER}`, ok: true, lastGoodAt: NOW, note: null }]);
  assert.equal(desks(model).length, 4);
  const text = plain(page.fragment(model));
  assert.match(text, /4 agents\. /);
  assert.match(text, /Waits for you \(0\)/);
  assert.doesNotMatch(text, /not read|or more/);
});

test('second computer failed, old or cut: non-waiting desks gray, waiting stays, #18 rules apply, head and coffee exclude remote desks', () => {
  const farWork = [
    worktree([agent({ orcaSessionId: 'far-home', state: 'done' })], { repo: 'home', bot: 'Porter', botHome: true }),
    worktree([
      agent({ orcaSessionId: 'far-w', state: 'working', taskTitle: '[Build] Far work' }),
      agent({ orcaSessionId: 'far-wait', state: 'waiting', taskTitle: '[QA] Need answer' }),
      agent({ orcaSessionId: 'far-done', state: 'done', stateStartedAt: NOW - 5 * MIN, taskTitle: '[QA] Far done' }),
    ], { bot: 'Porter' }),
  ];
  const make = (over) => raw({
    worktrees: [home({}, 'Keeper'), worktree([agent({ orcaSessionId: 'local-done', state: 'done', stateStartedAt: NOW - 3 * MIN, taskTitle: '[QA] Local done' })], { bot: 'Keeper' })],
    bots: ['Keeper', PAIRED_BOT],
    ps: NOT_READ,
    hosts: { [OTHER]: { lastGoodAt: NOW - 2 * MIN, failed: true, data: { worktrees: farWork, truncated: false, hostScope: { hostIds: ['local'], omittedHostIds: [] } }, ...over } },
  });
  for (const [label, over, note] of [
    ['failed', { lastGoodAt: NOW - 2 * MIN, failed: true }, 'old'],
    ['old by age', { lastGoodAt: NOW - 46000, failed: false }, 'old'],
    ['cut', { lastGoodAt: NOW, failed: false, data: { worktrees: farWork, truncated: true, hostScope: { hostIds: ['local'], omittedHostIds: [] } } }, 'list not complete'],
  ]) {
    const model = build(make(over));
    assert.deepEqual([model.waitingComplete, model.departmentsComplete, model.partial], [false, false, true], label);
    assert.equal(hostRows(model)[0].note, note, label);
    assert.equal(model.readAt, NOW, 'Data from HH:MM does not use the second computer');
    assert.equal(model.corner.length, 0, label);
    assert.equal(model.coffee.count, 1, 'coffee corner counts only this computer');
    if (note === 'old') {
      assert.equal(desks(model).find((d) => d.key === `host:${OTHER}:far-w`).status, 'gray', label);
      assert.equal(desks(model).find((d) => d.key === `host:${OTHER}:far-wait`).status, 'red', label);
      assert.ok(model.waiting.some((w) => w.text === 'Need answer'), label);
    }
    const html = page.fragment(model);
    assert.match(plain(html), /1 agent on this computer\./, label);
    assert.match(plain(html), /Waits for you \(1 or more\)/, label);
    assert.doesNotMatch(html, /Closed|class="tally"/, label);
    if (note === 'old') assert.ok(plain(html).includes(`${OTHER}: Old data, from ${hhmm(over.lastGoodAt)}`), label);
  }
});

test('unreachable vs good current read: "off" wins over old data, good current read has no line yet keeps waitingComplete false until bot list refreshes', () => {
  const base = (hostOver) => {
    const input = raw({
      worktrees: [home({ state: 'done' })],
      bots: ['Keeper'],
      ps: NOT_READ,
      hosts: { [OTHER]: { lastGoodAt: NOW - 2 * MIN, failed: true, data: { worktrees: OTHER_WORKTREES, truncated: false, hostScope: { hostIds: ['local'], omittedHostIds: [] } }, ...hostOver } },
    });
    input.bots.data.unreachable = [{ name: OTHER }];
    return build(input);
  };
  const offWithOld = base({});
  assert.deepEqual(hostRows(offWithOld), [{ name: `host:${OTHER}`, ok: false, lastGoodAt: NOW - 2 * MIN, note: 'off' }]);
  const panelText = plain(render(offWithOld).html);
  assert.ok(panelText.includes(`${OTHER} is off. Old data, from ${hhmm(NOW - 2 * MIN)}.`), 'sidebar does not say agents are not shown when cached desks are shown');
  assert.doesNotMatch(panelText, /Its agents are not shown/);

  const fresh = base({ lastGoodAt: NOW, failed: false });
  assert.deepEqual(hostRows(fresh), [{ name: `host:${OTHER}`, ok: true, lastGoodAt: NOW, note: null }]);
  assert.equal(fresh.departmentsComplete, true);
  assert.equal(fresh.waitingComplete, false, 'stale unreachable means its bots and items are not in bot list yet');
});

test('removed computer in stale cached unreachable is dropped when it is not in the paired list', () => {
  const input = raw({ worktrees: [home()], bots: ['Keeper'] });
  input.bots.data.unreachable = [{ name: OTHER }];
  input.paired = new Set(); // the collector: the last complete local read names no paired computer
  const model = build(input);
  assert.deepEqual(hostRows(model), []);
  assert.deepEqual([model.departmentsComplete, model.waitingComplete, model.partial], [true, true, false]);
});

test('two bots with the same name on two computers keep separate items, lead counts, corner marks and Chat done desks', () => {
  const quietInput = raw({
    worktrees: [home({ state: 'done' })],
    bots: ['Keeper', { name: 'Keeper', server: { name: OTHER, on: OTHER } }],
    ps: NOT_READ,
    hosts: { [OTHER]: [home({ state: 'done' })] },
  });
  const quietModel = build(quietInput);
  assert.deepEqual(quietModel.corner, [
    { name: 'Keeper', host: null, chat: true, desks: ['home-Keeper'] },
    { name: 'Keeper', host: OTHER, chat: true, desks: [`host:${OTHER}:home-Keeper`] },
  ]);
  const quietHtml = page.fragment(quietModel);
  assert.match(plain(quietHtml), /Keeper On this computer/);
  assert.match(plain(quietHtml), new RegExp(`Keeper On ${OTHER}`));

  const busyInput = raw({
    worktrees: [home({ state: 'done' }), crew(['working'])],
    items: [item({ uid: 'l1', status: 'needs_you', title: 'Local ask' }), item({ uid: 'l2', status: 'in_progress', title: 'Local work' })],
    bots: ['Keeper', { name: 'Keeper', server: { name: OTHER, on: OTHER } }],
    ps: NOT_READ,
    hosts: { [OTHER]: [home({ state: 'done' }), crew(['working', 'waiting'])] },
    hostItems: { [OTHER]: { Keeper: [item({ uid: 'r1', status: 'needs_you', title: 'Far ask' }), item({ uid: 'r2', status: 'in_progress', title: 'Far work' })] } },
  });
  const busyModel = build(busyInput);
  assert.equal(busyModel.homeDesks.length, 2);
  const localDone = busyModel.homeDesks.find((d) => d.host === null);
  const farDone = busyModel.homeDesks.find((d) => d.host === OTHER);
  assert.deepEqual([localDone.sentence, localDone.agents, localDone.openItems], ['Local work', 1, 2]);
  assert.deepEqual([farDone.sentence, farDone.agents, farDone.openItems], ['Far work', 2, 2]);
});

test('a worker on the second computer of a local bot counts one time for that bot', () => {
  const input = raw({
    worktrees: [home(), crew(['working'])],
    bots: ['Keeper', PAIRED_BOT],
    ps: NOT_READ,
    hosts: { [OTHER]: [worktree([agent({ orcaSessionId: 'far-k', state: 'working' })], { bot: 'Keeper' })] },
  });
  assert.equal(desks(build(input)).find((d) => d.key === 'home-Keeper').agents, 2);

  const onlyFar = build(raw({
    worktrees: [home({ state: 'done' })],
    bots: ['Keeper', PAIRED_BOT],
    ps: NOT_READ,
    hosts: { [OTHER]: [worktree([agent({ orcaSessionId: 'far-k', state: 'working' })], { bot: 'Keeper' })] },
  }));
  assert.deepEqual(onlyFar.corner.map((c) => c.name), ['Porter']);
  assert.equal(onlyFar.homeDesks.find((d) => d.key === 'home-Keeper').agents, 1);
});

test('with C in unreachable, or with no bot list, a home chat and a worker of C do not affect a local bot with the same name', () => {
  const unreach = raw({
    worktrees: [home({ state: 'done' })],
    bots: ['Keeper'],
    ps: NOT_READ,
    hosts: { [OTHER]: [home({ state: 'done', stateStartedAt: NOW }), worktree([agent({ orcaSessionId: 'far-k', state: 'working' })], { bot: 'Keeper' })] },
  });
  unreach.bots.data.unreachable = [{ name: OTHER }];
  const m1 = build(unreach);
  assert.deepEqual(m1.corner, [{ name: 'Keeper', host: null, chat: true, desks: ['home-Keeper'] }]);
  assert.equal(m1.homeDesks.filter((d) => d.host === null).length, 0);

  const noBots = raw({
    worktrees: [home({ state: 'done', stateStartedAt: NOW - 5 * MIN })],
    bots: ['Keeper'],
    ps: NOT_READ,
    hosts: { [OTHER]: [home({ state: 'done', stateStartedAt: NOW }), worktree([agent({ orcaSessionId: 'far-k', state: 'working' })], { bot: 'Keeper' })] },
  });
  noBots.bots = never;
  const m2 = build(noBots);
  assert.deepEqual(m2.homeDesks.map((d) => d.key).sort(), ['home-Keeper', `host:${OTHER}:home-Keeper`].sort());
});

test('Sam\'s Mac and office pc: lines, corner marks, escaped names, and space-free data-desks', () => {
  const sam = "Sam's Mac";
  const ps = { hostScope: { hostIds: ['local'], omittedHostIds: ['h2', 'h3'], omittedHostSelectors: [
    { hostId: 'h2', selector: "--environment 'Sam'\\''s Mac'" },
    { hostId: 'h3', selector: "--environment 'office pc'" },
  ] } };
  const input = raw({
    worktrees: [home({ state: 'done' })],
    bots: ['Keeper', { name: 'Keeper', server: { name: sam, on: 'srv-99' } }, { name: 'Baker', server: { name: 'office pc', on: 'office pc' } }],
    ps,
    hosts: { [sam]: [home({ state: 'done' }, 'Keeper')], 'office pc': [home({ state: 'done' }, 'Baker')] },
  });
  const html = page.fragment(build(input));
  const text = plain(html);
  assert.match(text, /Keeper On this computer/);
  assert.match(text, /Keeper On Sam&#39;s Mac/);
  assert.match(text, /Baker On office pc/);
  assert.doesNotMatch(text, /srv-99|not read|or more/);
  const items = [...html.matchAll(/<li data-key="(quiet[^"]*)" data-desks="([^"]*)"/g)];
  assert.equal(items.length, 3);
  assert.equal(new Set(items.map((m) => m[1])).size, 3);
  assert.ok(items.every((m) => !/\s/.test(m[2])), 'each desk key in data-desks has no spaces');
});

test('a failed item read keeps its own line in page and panel also when a computer has the same name', () => {
  const input = raw({
    bots: ['Keeper', { name: OTHER, server: { name: OTHER, on: OTHER } }],
    ps: NOT_READ,
    hostItems: { [OTHER]: { [OTHER]: never } },
  });
  input.items[OTHER] = never;
  const model = build(input);
  for (const text of [plain(page.fragment(model)), plain(render(model).html)]) {
    assert.ok(text.includes(`${OTHER} is not read`));
    assert.ok(text.includes(`items:${OTHER}: Not read`));
    assert.ok(text.includes(`items:${OTHER}:${OTHER}: Not read`));
  }
});
