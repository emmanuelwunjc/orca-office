import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildModel } from '../src/model.js';
import { render } from '../src/render.js';
import { fragment } from '../src/web/page.js';
import { NOW, MIN, CONFIG, NOT_READ, PAIRED_BOT, agent, worktree, item, raw } from './fixtures/make.js';

const build = (input, at = NOW) => buildModel(input, input.config, at);
const omit = (name) => ({ omittedHostIds: ['runtime:one'], omittedHostSelectors: [{ hostId: 'runtime:one', selector: `--environment ${name}` }] });
const hostRows = (model) => model.sources.filter((s) => s.name.startsWith('host:'));
const desks = (model) => model.departments.flatMap((d) => d.desks.map((desk) => ({ ...desk, department: d.name })));
const desk = (agentOver, worktreeOver, input = {}) => desks(build(raw({ worktrees: [worktree([agent(agentOver)], worktreeOver)], ...input })))[0];

test('department: config bot, bot home, title word, not sure', () => {
  assert.equal(desk({}, { bot: 'Checker', botHome: true }).department, 'Review');
  assert.equal(desk({}, { bot: 'Keeper', botHome: true }).department, 'Leads');
  assert.equal(desk({ parentPaneKey: 'p', taskTitle: 'Security pass' }).department, 'Security');
  assert.equal(desk({ parentPaneKey: 'p' }, { bot: 'Keeper' }).department, 'Not sure');
  assert.equal(desk({ parentPaneKey: 'p' }).department, 'Not sure');
  assert.equal(desk({ taskTitle: 'Security pass' }).department, 'Security', 'also with no parent pane');
});

const start = (taskTitle, worktreeOver, config = CONFIG) => desk({ taskTitle }, worktreeOver, { config });
const given = (...args) => [start(...args).department, start(...args).sentence];

test('start word: a department in any letter case leaves the title', () => {
  assert.deepEqual(given('[QA] Test the export'), ['QA', 'Test the export']);
  assert.deepEqual(given('  [qa]   Test the export '), ['QA', 'Test the export']);
  assert.deepEqual(given('[QA] [Build] x'), ['QA', '[Build] x'], 'the first word wins');
  assert.deepEqual(given('[QA] PR 12: fix the date'), ['QA', 'PR 12: fix the date']);
  assert.deepEqual(given('[QA] Security pass', { bot: 'Checker' }), ['QA', 'Security pass'], 'before bots and titleWords');
});

test('start word: a wrong form matches nothing and keeps the full text', () => {
  for (const title of ['[Design] Draw it', '[QA]Test', '[ QA ] Test', '[QA]', 'Test [QA] it', '[Leads] Plan the week']) {
    assert.deepEqual(given(title), ['Not sure', title], title);
  }
});

test('start word: the list comes from the config', () => {
  assert.deepEqual(given('[Design] Draw it', {}, { ...CONFIG, departments: ['Design'] }), ['Design', 'Draw it']);
  const { departments, ...none } = CONFIG;
  assert.deepEqual(given('[QA] Test it', {}, none), ['Not sure', '[QA] Test it']);
});

test('start word: a bot home chat does not read it', () => {
  assert.deepEqual(given('[QA] Test it', { bot: 'Keeper', botHome: true }), ['Leads', '[QA] Test it']);
  assert.deepEqual(given('[QA] Test it', { bot: 'Checker', botHome: true }), ['Review', '[QA] Test it']);
});

test('Not sure is the last block, also for a worker that a bot started', () => {
  const list = [
    worktree([agent({ parentPaneKey: 'p' })], { bot: 'Keeper' }),
    worktree([agent({ orcaSessionId: 'b', taskTitle: '[QA] Test it' })]),
  ];
  assert.deepEqual(build(raw({ worktrees: list })).departments.map((d) => d.name), ['QA', 'Not sure']);
});

test('a waiting row of an agent shows the title without the word', () => {
  const input = raw({ worktrees: [worktree([agent({ state: 'waiting', taskTitle: '[QA] Test the export' })])] });
  assert.equal(build(input).waiting[0].text, 'Test the export');
});

test('the panel and the web page show the same departments', () => {
  const model = build(raw({ worktrees: [worktree([agent({ taskTitle: '[QA] Test the export' })])] }));
  for (const html of [render(model).html, fragment(model)]) {
    assert.match(html, /QA/);
    assert.match(html, /Test the export/);
    assert.doesNotMatch(html, /\[QA\]/);
  }
});

test('rooms: each configured name one time, in order, also with no agent', () => {
  const config = { ...CONFIG, departments: ['Leads', 'QA', 'Not sure', 'QA', 'Intake'], bots: { Checker: 'Archive' }, titleWords: { a: 'Attic' } };
  assert.deepEqual(build(raw({ config })).rooms, ['Leads', 'QA', 'Intake']);
  assert.deepEqual(build(raw({ config: {} })).rooms, []);
});

test('project: config name, repo, bot home chat, not known', () => {
  assert.equal(desk().project, 'Lighthouse');
  assert.equal(desk({}, { repo: 'kite' }).project, 'kite');
  assert.equal(desk({}, { repo: 'home-folder', bot: 'Keeper', botHome: true }).project, 'Keeper');
  assert.equal(desk({}, { repo: 'h', bot: 'lighthouse-repo', botHome: true }).project, 'Lighthouse');
  assert.equal(desk({}, { repo: undefined }).project, null);
});

test('sentence: task title, conversation name, the newest open item of a lead, not known', () => {
  assert.equal(desk().sentence, 'Add the print layout.');
  assert.equal(desk({ taskTitle: '' }).sentence, 'Print work');
  assert.equal(desk({ taskTitle: '', conversationName: undefined }).sentence, null);
  const open = (title, updatedAt) => item({ uid: title, title, status: 'in_progress', chat: { id: 'session-1' }, updatedAt });
  const lead = { bot: 'Keeper', botHome: true };
  assert.equal(desk({}, lead, { items: [open('Old', 1), open('New', 2)] }).sentence, 'New');
  assert.equal(desk({ taskTitle: '' }, lead).sentence, 'No open work', 'a home chat never shows its own name');
});

test('state: color, quiet, done, unknown', () => {
  assert.equal(desk({ state: 'waiting' }).status, 'red');
  assert.equal(desk({ state: 'blocked' }).status, 'red');
  assert.equal(desk().status, 'green');
  assert.equal(desk({ updatedAt: NOW - 21 * MIN }).status, 'yellow');
  assert.equal(desk({ updatedAt: undefined }).status, 'gray');
  assert.equal(desk({ state: 'done' }), undefined);
  assert.equal(desk({ state: 'sleeping' }).status, 'gray');
  const model = build(raw({ worktrees: [worktree([agent({ state: 'sleeping' })])] }));
  assert.equal(model.waitingComplete, false);
  assert.equal(model.departmentsComplete, true);
});

test('time in work and quiet time, or not known', () => {
  assert.deepEqual([desk().minutes, desk().quietMinutes], [41, 2]);
  const lost = desk({ stateStartedAt: undefined, updatedAt: NOW + MIN });
  assert.deepEqual([lost.minutes, lost.quietMinutes], [null, null]);
});

test('a block shows its strongest state and counts working agents', () => {
  const one = (state, id, over) => agent({ state, orcaSessionId: id, ...over });
  const block = (list) => build(raw({ worktrees: [worktree(list, { bot: 'Checker' })] })).departments[0];
  const all = [one('working', 'a'), one('working', 'b', { updatedAt: NOW - 30 * MIN }), one('x', 'c'), one('waiting', 'd')];
  assert.deepEqual([block(all).status, block(all).working], ['red', 2]);
  assert.equal(block(all.slice(0, 3)).status, 'yellow');
  assert.equal(block([all[0], all[2]]).status, 'gray');
  assert.equal(block([all[0]]).status, 'green');
});

test('waiting: needs_you items, question text or title, snooze', () => {
  const rows = (items) => build(raw({ items })).waiting;
  assert.deepEqual(rows([item()]), [{ key: 'item:abc', project: 'Keeper', text: 'Title of the page', since: NOW - 12 * MIN, from: 'item', by: 'Keeper' }]);
  assert.equal(rows([item({ question: { text: 'A long question.' } })])[0].text, 'Title of the page', 'the title comes first');
  assert.equal(rows([item({ title: '', question: { text: 'Choose the title.' } })])[0].text, 'Choose the title.');
  assert.equal(rows([item({ snoozedUntil: NOW + MIN })]).length, 0);
  assert.equal(rows([item({ snoozedUntil: new Date(NOW + MIN).toISOString() })]).length, 0);
  assert.equal(rows([item({ snoozedUntil: NOW - MIN })]).length, 1);
  assert.equal(rows([item({ snoozedUntil: 'soon' })]).length, 1);
  assert.equal(rows([item({ status: 'in_progress' }), item({ status: 'waiting' })]).length, 0);
});

test('an unknown item status makes the list not complete', () => {
  for (const status of ['waiting', 'needs-you', 'asking']) {
    const model = build(raw({ items: [item({ status })] }));
    assert.equal(model.waitingComplete, false, status);
    assert.equal(model.sources.find((s) => s.name === 'items:Keeper').note, 'list not complete');
  }
});

test('waiting: agents over 60 s, never done, item and chat shown once', () => {
  const rows = (over, items) => build(raw({ worktrees: [worktree([agent({ state: 'waiting', ...over })])], items })).waiting;
  assert.equal(rows({ stateStartedAt: NOW - 60000 }).length, 0);
  assert.deepEqual(rows({ stateStartedAt: NOW - 61000 }), [
    { key: 'agent:session-1', project: 'Lighthouse', text: 'Add the print layout.', since: NOW - 61000, from: 'agent', by: null },
  ]);
  assert.equal(rows({ state: 'done' }).length, 0);
  const both = rows({}, [item({ chat: { id: 'session-1' } })]);
  assert.deepEqual(both.map((r) => [r.key, r.project]), [['item:abc', 'Lighthouse']]);
  assert.equal(rows({}, [item({ chat: { id: 'session-1' }, snoozedUntil: NOW + MIN })])[0].from, 'agent');
});

test('a waiting agent with no valid start time shows at once', () => {
  for (const stateStartedAt of [undefined, null, 'x', NOW + MIN]) {
    const model = build(raw({ worktrees: [worktree([agent({ state: 'blocked', stateStartedAt })])] }));
    assert.deepEqual(model.waiting.map((r) => [r.key, r.since]), [['agent:session-1', null]], String(stateStartedAt));
  }
});

test('not read, old, cut, omitted and unreachable never give a complete list', () => {
  const flags = (change, at = NOW) => {
    const input = raw({ worktrees: [worktree([agent()])] });
    change(input);
    const model = build(input, at);
    return [model.waitingComplete, model.departmentsComplete, model];
  };
  const never = { lastGoodAt: null, failed: true, data: null };
  assert.deepEqual(flags(() => {}).slice(0, 2), [true, true]);
  assert.deepEqual(flags((r) => { r.items.Keeper = never; }).slice(0, 2), [false, true]);
  assert.deepEqual(flags((r) => { r.bots = never; r.items = {}; }).slice(0, 2), [false, true]);
  assert.deepEqual(flags((r) => { r.agents = never; }).slice(0, 2), [false, false]);
  assert.deepEqual(flags((r) => { r.agents.data.truncated = true; }).slice(0, 2), [false, false]);
  assert.deepEqual(flags((r) => { delete r.agents.data.truncated; }).slice(0, 2), [false, false]);
  const omitted = flags((r) => { r.agents.data.hostScope = omit('Far desk'); });
  assert.deepEqual(omitted.slice(0, 2), [false, false]);
  assert.deepEqual(hostRows(omitted[2]), [{ name: 'host:Far desk', ok: false, lastGoodAt: null, note: 'not read' }]);
  const both = flags((r) => { r.agents.data.hostScope = omit('Far desk'); r.bots.data.unreachable = [{ name: 'Far desk' }]; });
  assert.deepEqual(hostRows(both[2]), [{ name: 'host:Far desk', ok: false, lastGoodAt: null, note: 'off' }], 'one computer, one row');
  const nameless = flags((r) => { r.agents.data.hostScope.omittedHostIds = ['runtime:one']; });
  assert.deepEqual(hostRows(nameless[2]).map((s) => s.name), ['host:name not known'], 'never an id');
  const far = flags((r) => { r.bots.data.unreachable = [{ name: 'Far desk' }]; });
  assert.deepEqual(far.slice(0, 2), [false, false]);
  assert.ok(far[2].sources.some((s) => s.name === 'host:Far desk'));
  const renamed = flags((r) => { r.bots.data.unreachable = [{ label: 'x' }]; });
  assert.ok(renamed[2].sources.some((s) => s.name === 'host:name not known'));
  assert.equal(renamed[0], false);
});

test('a failed read keeps the rows and greys the desks', () => {
  const input = raw({ worktrees: [worktree([agent(), agent({ orcaSessionId: 'w', state: 'waiting' })])] });
  input.agents.failed = true;
  const model = build(input);
  assert.deepEqual(desks(model).map((d) => d.status), ['gray', 'red']);
  assert.deepEqual(model.sources[0], { name: 'agents', ok: false, lastGoodAt: NOW, note: 'old' });
  assert.equal(model.waiting.length, 1);
});

test('clock one hour back, one day forward, and a source that never ran again', () => {
  const input = () => raw({ worktrees: [worktree([agent()])] });
  for (const at of [NOW - 3600000, NOW + 86400000, NOW + 46000]) {
    const model = build(input(), at);
    assert.deepEqual([model.waitingComplete, model.departmentsComplete, model.sources[0].note], [false, false, 'old'], String(at - NOW));
  }
  assert.equal(build(input(), NOW + 45000).departmentsComplete, true);
  const stale = input();
  stale.agents.lastGoodAt = NOW - 46000;
  assert.equal(build(stale).readAt, NOW - 46000);
});

test('a bad config shows an error line and no complete list', () => {
  const input = raw({ worktrees: [worktree([agent()])], config: { error: 'The config file is not valid.' } });
  const model = build(input);
  assert.deepEqual([model.error, model.waitingComplete, model.departmentsComplete], ['The config file is not valid.', false, false]);
  assert.equal(desks(model).length, 1);
});

test('progress: state, count, missing, bad JSON, done over total, old', () => {
  const at = new Date(NOW - MIN).toISOString();
  const row = (value) => build(raw({ progress: { Lighthouse: typeof value === 'string' || value === null ? value : JSON.stringify(value) } })).projects[0];
  const unknown = { name: 'Lighthouse', known: false, state: null, done: null, total: null, unit: null, goal: null, updatedAt: null, old: null };
  assert.deepEqual(row({ goal: 'First release', unit: 'tasks', done: 9, total: 20, updatedAt: at }),
    { name: 'Lighthouse', known: true, state: null, done: 9, total: 20, unit: 'tasks', goal: 'First release', updatedAt: NOW - MIN, old: false });
  assert.deepEqual(row({ state: 'Almost complete', done: 1, total: 2, updatedAt: at }),
    { name: 'Lighthouse', known: true, state: 'Almost complete', done: null, total: null, unit: null, goal: null, updatedAt: NOW - MIN, old: false });
  for (const bad of [null, '{bad', '[]', { done: 3, total: 2, updatedAt: at }, { done: 0, total: 0, updatedAt: at },
    { state: 'x'.repeat(61), updatedAt: at }, { state: 'a\nb', updatedAt: at }, { done: 1, total: 2 }]) {
    assert.deepEqual(row(bad), unknown, JSON.stringify(bad));
  }
  assert.equal(row({ done: 1, total: 2, updatedAt: new Date(NOW - 25 * 60 * MIN).toISOString() }).old, true);
  assert.deepEqual(build(raw()).projects.map((p) => p.name), ['Lighthouse', 'Year Book']);
});

test('the model has the expected data shape, key for key', () => {
  const model = build(raw({
    worktrees: [worktree([agent()])], items: [item()],
    progress: { Lighthouse: JSON.stringify({ done: 1, total: 2, updatedAt: new Date(NOW).toISOString() }) },
  }));
  const keys = (o) => Object.keys(o).join();
  assert.equal(keys(model), 'error,readAt,waitingComplete,departmentsComplete,ticketPrefixes,waiting,waitingSoon,projects,departments,homeDesks,corner,coffee,partial,rooms,sources');
  assert.equal(keys(model.waiting[0]), 'key,project,text,since,from,by');
  assert.equal(keys(model.projects[0]), 'name,known,state,done,total,unit,goal,updatedAt,old');
  assert.equal(keys(model.departments[0]), 'name,working,status,desks');
  assert.equal(keys(model.departments[0].desks[0]), 'key,project,sentence,status,minutes,quietMinutes,from,more,reason,jobFrom,tool,words,agents,openItems,host');
  assert.equal(keys(model.sources[0]), 'name,ok,lastGoodAt,note');
  assert.deepEqual(model.sources.map((s) => s.name), ['agents', 'bots', 'items:Keeper', 'progress:Lighthouse', 'progress:Year Book']);
  assert.equal(model.error, null);
});

test('one bad value in a title or a bot name does not stop the page', () => {
  const bad = { toString: 1 };
  const list = [
    worktree([agent({ parentPaneKey: 'p', taskTitle: bad })], { bot: 'Keeper' }),
    worktree([agent({ orcaSessionId: 'b' })], { bot: bad, botHome: true }),
    worktree([agent({ orcaSessionId: 'c', conversationName: bad, taskTitle: '' })], { repo: bad }),
  ];
  const model = build(raw({ worktrees: list, items: [item({ title: bad, question: { text: bad }, chat: { id: bad } })] }));
  assert.equal(desks(model).length, 3);
  assert.equal(model.waiting[0].text, null);
  const odd = build(raw({ worktrees: [worktree([agent({ orcaSessionId: bad, paneKey: bad, state: 'waiting' })])],
    items: [item({ uid: bad })], ps: { hostScope: { omittedHostIds: [bad] } } }));
  assert.equal(odd.waiting.length, 2);
});

test('a project shows the name in its progress file, else the name in the config', () => {
  const input = raw({
    config: { ...CONFIG, projects: { kite: 'Kite Days', 'year-book': 'Year Book' }, progress: ['kite', 'year-book'] },
    progress: { kite: JSON.stringify({ project: 'Kites', state: 'Done', updatedAt: new Date(NOW).toISOString() }), 'year-book': null },
  });
  const model = build(input);
  assert.deepEqual(model.projects.map((p) => p.name), ['Kites', 'Year Book']);
  assert.ok(model.sources.some((s) => s.name === 'progress:Year Book'));
});

const home = (over, bot = 'Keeper') => worktree([agent({ orcaSessionId: `home-${bot}`, paneKey: `pane-${bot}`, ...over })], { repo: 'home', bot, botHome: true });
const crew = (states, bot = 'Keeper') => worktree(states.map((state, i) => agent({ orcaSessionId: `${bot}-${i}`, state })), { bot });
const floor = (worktrees, over = {}) => build(raw({ worktrees, ...over }));
const quiet = (model) => model.corner?.map((c) => c.name);
const homeDesk = (model) => model.homeDesks.map((d) => d.key);

test('corner: a bot with a done home chat and done workers has no desk', () => {
  const model = floor([home({ state: 'done' }), crew(['done'])]);
  assert.deepEqual(model.corner, [{ name: 'Keeper', host: null, chat: true, desks: ['home-Keeper'] }]);
  assert.deepEqual([desks(model), model.homeDesks], [[], []]);
  assert.deepEqual(floor([]).corner, [{ name: 'Keeper', host: null, chat: false, desks: [] }], 'no home chat');
});

test('corner: a lead that works or waits with no worker keeps its desk', () => {
  for (const state of ['working', 'waiting']) {
    const model = floor([home({ state })]);
    assert.deepEqual([quiet(model), desks(model).map((d) => d.key)], [[], ['home-Keeper']], state);
  }
});

test('corner: an open "needs you" item keeps the desk of a done chat', () => {
  const model = floor([home({ state: 'done' })], { items: [item()] });
  assert.deepEqual([quiet(model), homeDesk(model)], [[], ['home-Keeper']]);
  assert.equal(model.homeDesks[0].status, 'done');
  const snoozed = floor([home({ state: 'done' })], { items: [item({ snoozedUntil: NOW + MIN })] });
  assert.deepEqual([quiet(snoozed), homeDesk(snoozed), snoozed.waiting], [[], ['home-Keeper'], []], 'a snoozed item is open');
  assert.equal(model.homeDesks[0].department, 'Leads');
  assert.deepEqual(model.departments, [], 'the panel does not get a done home chat');
});

test('corner: a worker that works or waits keeps the desk of the lead', () => {
  for (const state of ['working', 'waiting', 'blocked', 'paused']) {
    const model = floor([home({ state: 'done' }), crew(['done', state])]);
    assert.deepEqual([quiet(model), homeDesk(model)], [[], ['home-Keeper']], state);
  }
});

test('corner: a home chat in an unknown state is not in it', () => {
  assert.deepEqual(quiet(floor([home({ state: 'paused' })])), []);
});

test('corner: an item list that is not read, not complete or old', () => {
  const changes = [(s) => { Object.assign(s, { lastGoodAt: null, data: null }); }, (s) => { s.data = [item({ status: 'asking' })]; }, (s) => { s.failed = true; }];
  for (const change of changes) {
    const input = raw({ worktrees: [home({ state: 'done' })] });
    change(input.items.Keeper);
    const model = build(input);
    assert.deepEqual([quiet(model), homeDesk(model)], [[], ['home-Keeper']]);
  }
});

test('corner: a bot with a department in the config is not a lead', () => {
  const model = floor([home({ state: 'done' }, 'Checker')], { bots: ['Checker'] });
  assert.deepEqual([quiet(model), model.homeDesks.map((d) => d.department)], [[], ['Review']]);
});

test('one done desk for each bot, the newest, and none when a home chat is not done', () => {
  const chats = (states) => worktree(states.map((state, i) => agent({ orcaSessionId: `h${i}`, state, stateStartedAt: NOW - (9 - i) * MIN })), { bot: 'Keeper', botHome: true });
  assert.deepEqual(homeDesk(floor([chats(['done', 'done', 'done'])], { items: [item()] })), ['h2']);
  assert.deepEqual(homeDesk(floor([chats(['done', 'working'])])), []);
});

test('a partial read or a failed bot list: no lead count, no corner, no coffee; a done home chat has a desk', () => {
  const inputs = [raw({ worktrees: [home(), home({ state: 'done' }, 'Baker')], bots: ['Keeper', 'Baker'], ps: { truncated: true } }),
    raw({ worktrees: [home(), home({ state: 'done' }, 'Baker')], bots: ['Keeper', 'Baker'] })];
  inputs[1].bots.failed = true;
  for (const input of inputs) {
    const model = build(input);
    assert.deepEqual([model.corner, model.coffee, desks(model)[0].agents, homeDesk(model)], [null, null, null, ['home-Baker']]);
  }
});

test('lead count: the workers of its bot that are not done; open items of its bot', () => {
  const model = floor([home(), crew(['working', 'waiting', 'done']), crew(['working'], 'Baker')], { items: [item(), item({ uid: 'b', status: 'in_progress' })] });
  const lead = desks(model).find((d) => d.key === 'home-Keeper');
  assert.deepEqual([lead.agents, lead.openItems], [2, 2]);
  const worker = desks(model).find((d) => d.key === 'Keeper-0');
  assert.deepEqual([worker.agents, worker.openItems], [null, null]);
  const input = raw({ worktrees: [home()] });
  input.items.Keeper.failed = true;
  assert.equal(desks(build(input))[0].openItems, null);
});

test('coffee corner: one hour, 3 titles without the department word, "and N more"', () => {
  const done = (id, min, taskTitle) => agent({ orcaSessionId: id, state: 'done', stateStartedAt: NOW - min * MIN, taskTitle });
  const list = [done('a', 60, '[QA] Test the export'), done('b', 61, 'Too old'), done('c', 1, '[Build] Draw the map'),
    done('d', 5, 'Sort the list'), done('e', 9, 'Fix the date'), agent({ orcaSessionId: 'f', state: 'done', stateStartedAt: undefined })];
  const model = floor([worktree(list), home({ state: 'done' })]);
  assert.deepEqual(model.coffee, { count: 4, titles: ['Draw the map', 'Sort the list', 'Fix the date'], more: 1 });
});

test('card facts: the reason for the department', () => {
  assert.equal(desk({ taskTitle: '[QA] Test it' }).reason, 'word in the start text');
  assert.equal(desk({}, { bot: 'Checker' }).reason, 'bot in the config');
  assert.equal(desk({ taskTitle: 'Security pass' }).reason, 'word in the title');
  assert.equal(desk({}, { bot: 'Keeper', botHome: true }).reason, 'bot home chat');
  assert.equal(desk({}, { bot: 'Checker', botHome: true }).reason, 'bot in the config');
  assert.equal(desk().reason, 'no match');
});

test('card facts: job from, tool and last words', () => {
  const worker = (over) => desks(floor([home(), worktree([agent({ orcaSessionId: 'w', ...over })], { bot: 'Keeper' })])).find((d) => d.key === 'w');
  assert.equal(worker({ parentPaneKey: 'pane-Keeper' }).jobFrom, 'Keeper, from its home chat');
  assert.equal(worker({ parentPaneKey: 'other' }).jobFrom, 'Keeper');
  assert.equal(desk().jobFrom, null, 'no bot');
  assert.equal(desk({}, { bot: 'Keeper', botHome: true }).jobFrom, null);
  assert.deepEqual([desk().tool, desk().words], ['Edit', 'The map has a new layer.']);
  assert.equal(desk({ lastAssistantMessage: `\n  ${'\u{1F415}'.repeat(200)}` }).words, '\u{1F415}'.repeat(160));
  const bare = desk({ toolName: undefined, lastAssistantMessage: null, updatedAt: undefined });
  assert.deepEqual([bare.tool, bare.words, bare.quietMinutes], [null, null, null]);
  assert.equal(desk({ toolName: `${'x'.repeat(200)}\nmore` }).tool, 'x'.repeat(160), 'one line, with the same limit');
});

test('card facts: last words lose paired marks, and names and numbers keep theirs', () => {
  const words = (message) => desk({ lastAssistantMessage: message }).words;
  assert.equal(words('## The **map** has a `new` layer'), 'The map has a new layer');
  assert.equal(words('__done__. Next: **the legend**.'), 'done. Next: the legend.');
  for (const same of ['a_b', 'snake_case_name', '2*3', '#12', '__init__.py', '2 * 3 * 4', 'a ** b']) assert.equal(words(same), same);
  assert.equal(words('Read `__init__` and `a**b**c`'), 'Read __init__ and a**b**c', 'code keeps its text');
  assert.equal(words(`${'x'.repeat(155)} **bold words** end`), `${'x'.repeat(155)} bold`, 'removal runs before the cut');
  assert.equal(words(' **a'.repeat(100000)), '**a '.repeat(40), 'a very long line with open marks costs little');
  assert.equal(desk({ toolName: '**Edit** `x`' }).tool, '**Edit** `x`', 'the last step keeps its text');
});

// One computer is not read. Keeper is quiet, Baker has one worker at work and one that finished, Porter is of the other computer.
const partFloor = (over = {}) => raw({
  worktrees: [home({ state: 'done' }), home({}, 'Baker'), crew(['working', 'done'], 'Baker')],
  bots: ['Keeper', 'Baker', PAIRED_BOT, { name: 'Nuller', server: null }], ps: NOT_READ, ...over,
});
const counts = (model) => [model.partial, quiet(model), desks(model).find((d) => d.key === 'home-Baker')?.agents ?? null, model.coffee?.count ?? null];

test('one computer not read: the bots of this computer keep the corner and the counts', () => {
  const model = build(partFloor());
  assert.deepEqual(counts(model), [true, ['Keeper', 'Nuller'], 1, 1], 'a bot with server.on is not quiet, also with a current empty item list');
  assert.deepEqual(homeDesk(model), [], 'the quiet bot has no desk');
  assert.deepEqual([model.departmentsComplete, model.waitingComplete], [false, false]);
  assert.deepEqual(hostRows(model).map((s) => [s.name, s.note]), [['host:office-pc', 'not read']]);
});

test('a computer that is off follows the rules of a computer that is not read', () => {
  const input = partFloor({ ps: {} });
  input.bots.data.unreachable = [{ name: 'Far desk' }];
  assert.deepEqual(counts(build(input)), [true, ['Keeper', 'Nuller'], 1, 1]);
});

test('all computers read: no part count, and each bot follows the usual rules of the corner', () => {
  assert.deepEqual(counts(build(partFloor({ ps: {} }))), [false, ['Keeper', 'Porter', 'Nuller'], 1, 1]);
});

test('one computer not read, and this computer old or cut, a config error, or a bot list old or cut: no corner and no count', () => {
  const changes = [
    (input) => { input.agents.data.truncated = true; }, (input) => { input.agents.failed = true; },
    (input) => { input.config = { error: 'The config file is not valid.' }; },
    (input) => { input.bots.failed = true; }, (input) => { delete input.bots.data.unreachable; },
  ];
  for (const [at, change] of changes.entries()) {
    const input = partFloor();
    change(input);
    const model = build(input);
    assert.deepEqual([model.partial, model.corner, model.coffee, desks(model).map((d) => d.agents).filter((n) => n !== null)], [false, null, null, []], `change ${at}`);
  }
});
