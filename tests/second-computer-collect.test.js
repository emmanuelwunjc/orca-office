import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guard, parseSelector } from '../src/collect.js';
import { buildModel } from '../src/model.js';
import { page } from '../src/web/page.js';
import { NOW, CONFIG, OTHER, NOT_READ, PAIRED_BOT, OTHER_PS, psReply, botsReply, itemsReply, agent, worktree, item } from './fixtures/make.js';
import { PS, BOTS, ITEMS, plain, flush, rig } from './fixtures/rig.js';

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
  await flush();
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
  await flush();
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
  await flush();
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

  assert.equal(typeof finishLatePs, 'function', 'late remote worktree read started');
  assert.equal(typeof finishLateItems, 'function', 'late remote item read started');
  finishLatePs();
  finishLateItems();
  await flush();
  const afterLate = await r.collector.read();
  assert.deepEqual([afterLate.hosts, afterLate.hostItems], [{}, {}]);
  const text = plain(page.fragment(buildModel(afterLate, afterLate.config, r.clock.at)));
  assert.doesNotMatch(text, /Paint the shed|Far question|Late question|office-pc/);
});

test('off then on again: waiting items stay while off, never report a false exact zero on wake, and refresh after wake', async () => {
  const r = rig({
    [PS]: psReply([worktree([agent()])], NOT_READ),
    [`${PS} --environment ${OTHER}`]: OTHER_PS,
    [BOTS]: botsReply(['Keeper', PAIRED_BOT]),
    [ITEMS('Keeper')]: itemsReply([]),
    [`${ITEMS('Porter')} --environment ${OTHER}`]: itemsReply([item({ uid: 'far-ask', title: 'Far question' })]),
  });
  await r.cycle();
  await flush();
  const initial = buildModel(await r.collector.read(), CONFIG, r.clock.at);
  assert.deepEqual([initial.waitingComplete, initial.waiting.map((w) => w.text)], [true, ['Far question']]);

  // Computer goes off and the next bot read (after 10 min) puts it in unreachable with no Porter.
  r.all[`${PS} --environment ${OTHER}`] = new Error('remote_runtime_unavailable');
  r.all[`${ITEMS('Porter')} --environment ${OTHER}`] = new Error('remote_runtime_unavailable');
  r.all[BOTS] = botsReply(['Keeper'], [{ name: OTHER }]);
  r.clock.at = NOW + 601000;
  await r.cycle();
  await flush();
  const whileOff = buildModel(await r.collector.read(), CONFIG, r.clock.at);
  assert.equal(whileOff.waitingComplete, false);
  assert.deepEqual(whileOff.waiting.map((w) => w.text), ['Far question'], 'waiting row stays while computer is off');

  // Computer wakes up: worktree read succeeds first; bot list refreshes and re-reads items.
  r.all[`${PS} --environment ${OTHER}`] = OTHER_PS;
  r.all[`${ITEMS('Porter')} --environment ${OTHER}`] = itemsReply([item({ uid: 'far-ask-2', title: 'Wake question' })]);
  r.all[BOTS] = botsReply(['Keeper', PAIRED_BOT]);
  r.clock.at = NOW + 620000;
  await r.cycle();
  await flush();
  // The wake-up bot list read ended in this cycle: the count is exact and the waiting row is there.
  const midWake = buildModel(await r.collector.read(), CONFIG, r.clock.at);
  assert.equal(midWake.waitingComplete, true);
  assert.ok(midWake.waiting.length >= 1, 'waiting row never vanishes on wake');
  await r.cycle();
  await flush();
  const awake = buildModel(await r.collector.read(), CONFIG, r.clock.at);
  assert.equal(awake.waitingComplete, true);
  assert.deepEqual(awake.waiting.map((w) => w.text), ['Wake question']);
});

test('re-adding a removed computer refreshes the bot list and reads its items before reporting waitingComplete', async () => {
  const r = rig({
    [PS]: psReply([worktree([agent()])], NOT_READ),
    [`${PS} --environment ${OTHER}`]: OTHER_PS,
    [BOTS]: botsReply(['Keeper', PAIRED_BOT]),
    [ITEMS('Keeper')]: itemsReply([]),
    [`${ITEMS('Porter')} --environment ${OTHER}`]: itemsReply([item({ uid: 'far-ask', title: 'Far question' })]),
  });
  await r.cycle();
  await flush();

  // Remove office-pc.
  r.all[PS] = psReply([worktree([agent()])]);
  r.clock.at = NOW + 16000;
  await r.cycle();
  assert.deepEqual((await r.collector.read()).hostItems, {});

  // Re-add office-pc before the 10-minute bot interval: bot list becomes due and re-reads Porter's items.
  r.all[PS] = psReply([worktree([agent()])], NOT_READ);
  r.clock.at = NOW + 32000;
  await r.cycle();
  await flush();
  const back = buildModel(await r.collector.read(), CONFIG, r.clock.at);
  assert.equal(back.waitingComplete, true);
  assert.deepEqual(back.waiting.map((w) => w.text), ['Far question']);
});

test('removing a computer that was off removes its "is off" line and restores full counts immediately', async () => {
  const r = rig({
    [PS]: psReply([worktree([agent()])], NOT_READ),
    [`${PS} --environment ${OTHER}`]: new Error('remote_runtime_unavailable'),
    [BOTS]: botsReply(['Keeper'], [{ name: OTHER }]),
    [ITEMS('Keeper')]: itemsReply([]),
  });
  await r.cycle();
  await flush();
  const offModel = buildModel(await r.collector.read(), CONFIG, r.clock.at);
  assert.match(plain(page.fragment(offModel)), /office-pc is off/);
  assert.equal(offModel.partial, true);

  // Remove office-pc from local omittedHostIds while cached bot list still has it in unreachable.
  r.all[PS] = psReply([worktree([agent()])]);
  r.clock.at = NOW + 16000;
  const after = buildModel(await r.cycle(), CONFIG, r.clock.at);
  assert.deepEqual([after.departmentsComplete, after.waitingComplete, after.partial], [true, true, false]);
  const text = plain(page.fragment(after));
  assert.doesNotMatch(text, /office-pc|on this computer|or more/);
  assert.match(text, /Waits for you \(0\)/);
});

test('server starts with second computer off: wake keeps "or more" until refreshed bot list and item reads finish', async () => {
  let finishRefreshBots;
  let botCalls = 0;
  const r = rig({
    [PS]: psReply([worktree([agent()])], NOT_READ),
    [`${PS} --environment ${OTHER}`]: new Error('remote_runtime_unavailable'),
    [BOTS]: () => (++botCalls === 1
      ? botsReply(['Keeper'], [{ name: OTHER }])
      : new Promise((ok) => { finishRefreshBots = () => ok(botsReply(['Keeper', PAIRED_BOT])); })),
    [ITEMS('Keeper')]: itemsReply([]),
  });
  await r.cycle();
  await flush();

  // Computer wakes up: worktree read succeeds and marks bot list due while refresh is still in flight.
  r.all[`${PS} --environment ${OTHER}`] = OTHER_PS;
  r.all[`${ITEMS('Porter')} --environment ${OTHER}`] = itemsReply([item({ uid: 'wake-1', title: 'Started off ask' })]);
  r.clock.at = NOW + 16000;
  const duringRefresh = buildModel(await r.cycle(), CONFIG, r.clock.at);
  assert.equal(typeof finishRefreshBots, 'function', 'wake marks bot list due and starts a refresh');
  assert.deepEqual([duringRefresh.departmentsComplete, duringRefresh.waitingComplete], [true, false]);

  // Once the refreshed bot list and Porter item read finish, waitingComplete becomes true with the new item.
  finishRefreshBots();
  await r.collector.settled();
  await flush();
  const ready = buildModel(await r.collector.read(), CONFIG, r.clock.at);
  assert.equal(ready.waitingComplete, true);
  assert.deepEqual(ready.waiting.map((w) => w.text), ['Started off ask']);
});

test('a computer that answers while the bot list calls it unreachable gets one new bot list read, then waits 600 s', async () => {
  const r = rig({
    [PS]: psReply([worktree([agent()])], NOT_READ),
    [`${PS} --environment ${OTHER}`]: OTHER_PS,
    [BOTS]: botsReply(['Keeper'], [{ name: OTHER }]),
  });
  const botReads = () => r.lines().filter((line) => line === BOTS).length;
  for (let poll = 0; poll < 5; poll += 1) {
    r.clock.at = NOW + poll * 16000;
    await r.cycle();
    await flush();
  }
  assert.equal(botReads(), 2, 'the first read and one wake-up read');
  r.clock.at = NOW + 700000;
  await r.cycle();
  assert.equal(botReads(), 3, 'the normal interval still applies');
});

test('a bot list read that ends after a computer is removed does not bring back its "is off" line', async () => {
  let finishLate;
  let botReads = 0;
  const off = botsReply(['Keeper'], [{ name: OTHER }]);
  const r = rig({
    [PS]: psReply([worktree([agent()])], NOT_READ),
    [`${PS} --environment ${OTHER}`]: new Error('remote_runtime_unavailable'),
    [BOTS]: () => (++botReads === 1 ? off : new Promise((ok) => { finishLate = () => ok(off); })),
    [ITEMS('Keeper')]: itemsReply([]),
  });
  await r.cycle();
  await flush();
  r.clock.at = NOW + 601000;
  await r.collector.read(); // starts a slow bot list read
  r.all[PS] = psReply([worktree([agent()])]);
  r.clock.at = NOW + 617000;
  await r.collector.read(); // removes the computer
  await flush();
  r.clock.at = NOW + 618000;
  finishLate();
  await flush();
  const after = buildModel(await r.collector.read(), CONFIG, r.clock.at);
  assert.deepEqual([after.waitingComplete, after.partial], [true, false]);
  assert.doesNotMatch(plain(page.fragment(after)), /office-pc/);

  r.all[PS] = psReply([worktree([agent()])], { truncated: true });
  r.clock.at = NOW + 634000;
  const cut = buildModel(await r.cycle(), CONFIG, r.clock.at);
  assert.doesNotMatch(plain(page.fragment(cut)), /office-pc/, 'a cut local read does not bring the computer back');
});
