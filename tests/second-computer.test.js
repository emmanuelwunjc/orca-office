import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCollector, guard, parseSelector } from '../src/collect.js';
import { buildModel } from '../src/model.js';
import { render } from '../src/render.js';
import { page } from '../src/web/page.js';
import { NOW, MIN, CONFIG, OTHER, NOT_READ, PAIRED_BOT, OTHER_WORKTREES, OTHER_PS, psReply, botsReply, itemsReply, agent, worktree, item, raw } from './fixtures/make.js';

const PS = 'orca worktree ps --limit 2000 --json';
const BOTS = 'orca bot list --json';
const ITEMS = (bot) => `orca bot item list --bot ${bot} --status needs-you,in-progress --limit 100 --json`;
const build = (input, at = NOW) => buildModel(input, input.config, at);
const desks = (model) => model.departments.flatMap((d) => d.desks.map((desk) => ({ ...desk, department: d.name })));
const hostRows = (model) => model.sources.filter((s) => s.name.startsWith('host:'));
const home = (over, bot = 'Keeper') => worktree([agent({ orcaSessionId: `home-${bot}`, paneKey: `pane-${bot}`, ...over })], { repo: 'home', bot, botHome: true });
const crew = (states, bot = 'Keeper') => worktree(states.map((state, i) => agent({ orcaSessionId: `${bot}-${i}`, state })), { bot });
const plain = (text) => text.replace(/<\/?bdi>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const hhmm = (ms) => new Date(ms).toTimeString().slice(0, 5);
const never = { lastGoodAt: null, failed: true, data: null };

function rig(replies = {}) {
  const calls = [];
  const clock = { at: NOW };
  const all = { [PS]: psReply([worktree([agent()])]), [BOTS]: botsReply(), [ITEMS('Keeper')]: itemsReply([item()]), ...replies };
  const run = async (argv, opts) => {
    calls.push({ argv, opts });
    let reply = all[argv.join(' ')];
    if (typeof reply === 'function') reply = await reply();
    if (reply instanceof Error) throw reply;
    return typeof reply === 'string' ? reply : JSON.stringify(reply);
  };
  const readText = async (path) => (path.endsWith('config.json') ? JSON.stringify(CONFIG) : Promise.reject(Object.assign(new Error('missing'), { code: 'ENOENT' })));
  const collector = createCollector({ run, readText, now: () => clock.at, home: '/home/x' });
  const cycle = async () => { await collector.read(); await collector.settled(); return collector.read(); };
  return { collector, calls, clock, all, cycle, lines: () => calls.map((c) => c.argv.join(' ')) };
}

test('guard allows only the three --environment forms and refuses all others', async () => {
  const seen = [];
  const safe = guard(async (argv) => { seen.push(argv); return ''; });
  const good = [
    ['orca', 'worktree', 'ps', '--limit', '2000', '--json', '--environment', 'office-pc'],
    ['orca', 'worktree', 'ps', '--limit', '2000', '--json', '--environment', 'office pc'],
    ['orca', 'worktree', 'ps', '--limit', '2000', '--json', '--environment', "Sam's Mac"],
    ['orca', 'bot', 'item', 'list', '--bot', 'Porter', '--status', 'needs-you,in-progress', '--limit', '100', '--json', '--environment', 'office-pc'],
    ['orca', 'bot', 'item', 'list', '--bot', 'Porter', '--status', 'needs-you,in-progress', '--limit', '100', '--json', '--cursor', 'c2', '--environment', 'srv-1'],
  ];
  for (const argv of good) await safe(argv, {});
  assert.equal(seen.length, good.length);
  const bad = [
    ['orca', 'bot', 'list', '--json', '--environment', 'office-pc'],
    ['orca', 'worktree', 'ps', '--limit', '2000', '--json', '--environment', ''],
    ['orca', 'worktree', 'ps', '--limit', '2000', '--json', '--environment', '-bad'],
    ['orca', 'worktree', 'ps', '--limit', '2000', '--json', '--environment', 'local'],
    ['orca', 'worktree', 'ps', '--limit', '2000', '--json', '--environment'],
    ['orca', 'bot', 'item', 'list', '--bot', 'Porter', '--status', 'needs-you,in-progress', '--limit', '100', '--json', '--environment', 'local'],
    ['orca', 'bot', 'item', 'list', '--bot', 'Porter', '--status', 'needs-you,in-progress', '--limit', '100', '--json', '--environment', '-bad'],
    ['orca', 'bot', 'item', 'list', '--bot', 'Porter', '--status', 'needs-you,in-progress', '--limit', '100', '--json', '--environment', 'office-pc', '--cursor', 'c2'],
  ];
  for (const argv of bad) await assert.rejects(safe(argv, {}), /not allowed/, argv.join(' '));
  assert.equal(seen.length, good.length);
});

test('parseSelector unquotes single-quoted names with spaces and apostrophes', () => {
  assert.equal(parseSelector('--environment office-pc'), 'office-pc');
  assert.equal(parseSelector("--environment 'office pc'"), 'office pc');
  assert.equal(parseSelector("--environment 'Sam'\\''s Mac'"), "Sam's Mac");
  assert.equal(parseSelector("--environment 'office pc '"), 'office pc ');
  for (const bad of ['', '--environment ', "--environment ''", "--environment '   '", 'office-pc', null, undefined]) {
    assert.equal(parseSelector(bad), null, String(bad));
  }
});

test('collector reads omitted computers and paired bot items, with spaces and quotes, and ignores third computers', async () => {
  const replies = {
    [PS]: psReply([worktree([agent()])], {
      hostScope: {
        hostIds: ['local'],
        omittedHostIds: ['h2', 'h3', 'h4'],
        omittedHostSelectors: [
          { hostId: 'h2', selector: `--environment ${OTHER}` },
          { hostId: 'h3', selector: "--environment 'office pc'" },
          { hostId: 'h4', selector: "--environment 'Sam'\\''s Mac'" },
        ],
      },
    }),
    [`${PS} --environment ${OTHER}`]: psReply(OTHER_PS.result.worktrees, {
      hostScope: { hostIds: ['local'], omittedHostIds: ['h9'], omittedHostSelectors: [{ hostId: 'h9', selector: '--environment third-pc' }] },
    }),
    [`${PS} --environment office pc`]: psReply([worktree([agent({ orcaSessionId: 'sp-1' })])]),
    [`${PS} --environment Sam's Mac`]: psReply([worktree([agent({ orcaSessionId: 'sam-1' })])]),
    [BOTS]: botsReply([
      'Keeper',
      PAIRED_BOT,
      { name: 'Keeper', server: { name: OTHER, on: OTHER } },
      { name: 'Porter', server: { name: "Sam's Mac", on: 'srv-sam' } },
    ]),
    [`${ITEMS('Porter')} --environment ${OTHER}`]: itemsReply([item({ uid: 'p1' })], 'c2'),
    [`${ITEMS('Porter')} --cursor c2 --environment ${OTHER}`]: itemsReply([item({ uid: 'p2' })]),
    [`${ITEMS('Keeper')} --environment ${OTHER}`]: itemsReply([item({ uid: 'k-far' })]),
    [`${ITEMS('Porter')} --environment srv-sam`]: itemsReply([item({ uid: 'sam-item' })]),
  };
  const r = rig(replies);
  await r.cycle();
  await new Promise((ok) => setTimeout(ok, 20));
  const out = await r.collector.read();
  assert.equal(out.hosts[OTHER].data.worktrees.length, 2);
  assert.equal(out.hosts['office pc'].data.worktrees[0].agents[0].orcaSessionId, 'sp-1');
  assert.equal(out.hosts["Sam's Mac"].data.worktrees[0].agents[0].orcaSessionId, 'sam-1');
  assert.equal(out.hosts['third-pc'], undefined, 'a computer left out by another computer is not read');
  assert.deepEqual(out.hostItems[OTHER].Porter.data.map((i) => i.uid), ['p1', 'p2']);
  assert.deepEqual(out.hostItems[OTHER].Keeper.data.map((i) => i.uid), ['k-far']);
  assert.deepEqual(out.items.Keeper.data.map((i) => i.uid), ['abc']);
  assert.deepEqual(out.hostItems["Sam's Mac"].Porter.data.map((i) => i.uid), ['sam-item']);
  assert.ok(r.calls.some((c) => c.argv.at(-2) === '--environment' && c.argv.at(-1) === 'office pc'));
  assert.ok(r.calls.some((c) => c.argv.at(-2) === '--environment' && c.argv.at(-1) === "Sam's Mac"));
  assert.ok(r.calls.some((c) => c.argv.at(-2) === '--environment' && c.argv.at(-1) === 'srv-sam'));
  assert.ok(r.lines().every((line) => !line.includes('third-pc')));
});

test('settled() does not wait for a remote worktree read or remote item read that never ends', async () => {
  const hang = () => new Promise(() => {});
  const r = rig({
    [PS]: psReply([worktree([agent()])], NOT_READ),
    [`${PS} --environment ${OTHER}`]: hang,
    [BOTS]: botsReply(['Keeper', PAIRED_BOT]),
    [`${ITEMS('Porter')} --environment ${OTHER}`]: hang,
  });
  const out = await r.cycle();
  assert.equal(out.agents.data.worktrees.length, 1);
  assert.equal(out.items.Keeper.data.length, 1);
  assert.equal(out.hosts[OTHER].lastGoodAt, null);
  assert.equal(out.hostItems[OTHER].Porter.lastGoodAt, null);
});

test('a selector name that is empty, starts with "-", is "local", or is missing never runs', async () => {
  const r = rig({
    [PS]: psReply([worktree([agent()])], {
      hostScope: {
        hostIds: ['local'],
        omittedHostIds: ['h1', 'h2', 'h3', 'h4', 'h5'],
        omittedHostSelectors: [
          { hostId: 'h1', selector: '--environment ' },
          { hostId: 'h2', selector: '--environment -bad' },
          { hostId: 'h3', selector: '--environment local' },
          { hostId: 'h4', selector: 'bad-prefix' },
        ],
      },
    }),
    [BOTS]: botsReply([
      'Keeper',
      { name: 'A', server: { name: 'bad-1', on: '' } },
      { name: 'B', server: { name: 'bad-2', on: '-x' } },
      { name: 'C', server: { name: 'bad-3', on: 'local' } },
      { name: 'D', server: { name: 'bad-4' } },
    ]),
  });
  await r.cycle();
  await new Promise((ok) => setTimeout(ok, 20));
  assert.ok(r.calls.every((c) => !c.argv.includes('--environment')));
});

test('a computer leaving the list removes its desks, waiting rows, items and line, even after late reads; failed or cut local reads remove nothing', async () => {
  let finishLatePs;
  let finishLateItems;
  let psCalls = 0;
  let itemCalls = 0;
  const r = rig({
    [PS]: psReply([worktree([agent()])], NOT_READ),
    [`${PS} --environment ${OTHER}`]: () => (++psCalls === 1 ? OTHER_PS : new Promise((ok) => { finishLatePs = () => ok(OTHER_PS); })),
    [BOTS]: botsReply(['Keeper', PAIRED_BOT]),
    [`${ITEMS('Porter')} --environment ${OTHER}`]: () => (++itemCalls === 1
      ? itemsReply([item({ uid: 'far-ask', title: 'Far question' })])
      : new Promise((ok) => { finishLateItems = () => ok(itemsReply([item({ uid: 'late-ask', title: 'Late question' })])); })),
  });
  await r.cycle();
  await new Promise((ok) => setTimeout(ok, 20));
  const good = await r.collector.read();
  assert.equal(good.hosts[OTHER].data.worktrees.length, 2);
  assert.equal(good.hostItems[OTHER].Porter.data.length, 1);

  r.all[PS] = new Error('exit 1');
  r.clock.at = NOW + 16000;
  assert.equal((await r.cycle()).hosts[OTHER].data.worktrees.length, 2, 'failed local read removes nothing');

  r.all[PS] = psReply([worktree([agent()])], { truncated: true });
  r.clock.at = NOW + 32000;
  assert.equal((await r.cycle()).hosts[OTHER].data.worktrees.length, 2, 'cut local read removes nothing');

  r.clock.at = NOW + 65000;
  await r.collector.read(); // starts slow late reads for office-pc
  r.all[PS] = psReply([worktree([agent()])]);
  r.clock.at = NOW + 82000;
  const gone = await r.cycle();
  assert.deepEqual([gone.hosts, gone.hostItems], [{}, {}]);

  finishLatePs?.();
  finishLateItems?.();
  await new Promise((ok) => setTimeout(ok, 20));
  const afterLate = await r.collector.read();
  assert.deepEqual([afterLate.hosts, afterLate.hostItems], [{}, {}]);
  const text = plain(page.fragment(buildModel(afterLate, afterLate.config, r.clock.at)));
  assert.doesNotMatch(text, /Paint the shed|Far question|Late question|office-pc/);
});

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

test('unreachable vs good current read: "off" wins over old data, good current read wins over stale unreachable', () => {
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
  assert.deepEqual(hostRows(base({})), [{ name: `host:${OTHER}`, ok: false, lastGoodAt: NOW - 2 * MIN, note: 'off' }]);
  const fresh = base({ lastGoodAt: NOW, failed: false });
  assert.deepEqual(hostRows(fresh), [{ name: `host:${OTHER}`, ok: true, lastGoodAt: NOW, note: null }]);
  assert.equal(fresh.departmentsComplete, true);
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
