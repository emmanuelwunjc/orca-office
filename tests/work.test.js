import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildModel } from '../src/model.js';
import { render } from '../src/render.js';
import { NOW, agent, worktree, item, raw } from './fixtures/make.js';

const ME = 'session-1';
const HOME = { bot: 'Keeper', botHome: true };
const work = (title, chat, updatedAt = 1, over = {}) => item({ uid: title, title, status: 'in_progress', chat: chat && { id: chat }, updatedAt, ...over });
const request = (text) => ({ botLatestRequest: { from: 'person', text } });

// One home chat (session-1), and maybe other agents. `source` changes the item source of the bot.
function run({ items = [], me = {}, over = HOME, others = [], source = {} } = {}) {
  const input = raw({ worktrees: [worktree([agent(me), ...others], over)], items });
  Object.assign(input.items.Keeper, source);
  const model = buildModel(input, input.config, NOW);
  const desk = model.departments.flatMap((d) => d.desks).find((d) => d.key === ME);
  return { desk, model, got: [desk.from, desk.sentence, desk.more] };
}

test('item: the in_progress item of this chat that changed last, and the count of the others', () => {
  const items = [work('Old', ME, 1), work('New', ME, 2), work('Loose', null, 9)];
  assert.deepEqual(run({ items }).got, ['item', 'New', 1]);
});

test('item: also for a home chat in a config.bots department', () => {
  const input = raw({ worktrees: [worktree([agent()], { bot: 'Checker', botHome: true })] });
  input.items = { Checker: { lastGoodAt: NOW, failed: false, data: [work('Check the map', ME)] } };
  const [department] = buildModel(input, input.config, NOW).departments;
  assert.deepEqual([department.name, department.desks[0].sentence], ['Review', 'Check the map']);
});

test('bot-item: a replaced home chat shows the item of the chat that is done or gone', () => {
  const done = [agent({ orcaSessionId: 'before', state: 'done' })];
  assert.deepEqual(run({ items: [work('From before', 'before')], others: done }).got, ['bot-item', 'From before', 0]);
  const items = [work('No link', null, 1), work('Chat gone', 'gone', 2)];
  assert.deepEqual(run({ items }).got, ['bot-item', 'Chat gone', 1]);
});

test('bot-item: an item of a different chat at work does not show', () => {
  const others = [agent({ orcaSessionId: 'other', state: 'waiting' })];
  assert.deepEqual(run({ items: [work('Theirs', 'other')], others }).got, ['title', 'Add the print layout.', 0]);
});

test('title, never the conversation name', () => {
  assert.deepEqual(run().got, ['title', 'Add the print layout.', 0]);
  assert.deepEqual(run({ me: { taskTitle: '' } }).got, ['none', 'No open work', 0]);
});

test('request: text, or name for an automation', () => {
  const me = (more) => ({ taskTitle: '', ...more });
  assert.deepEqual(run({ me: me(request('Print the list.')) }).got, ['request', 'Print the list.', 0]);
  assert.deepEqual(run({ me: me({ botLatestRequest: { from: 'automation', name: 'Night check' } }) }).got, ['request', 'Night check', 0]);
  assert.deepEqual(run({ me: me(request('x'.repeat(80))) }).got[0], 'request');
});

test('request: not more than one line, not long, not markup, not a relay header', () => {
  for (const text of ['Line one\nLine two', 'Line one\u2028two', 'x'.repeat(81), '<task>go</task>', '──── from the desk ────', '  ────', '  <b>', '', 7]) {
    assert.deepEqual(run({ me: { taskTitle: '', ...request(text) } }).got, ['none', 'No open work', 0], String(text));
  }
});

test('old item data is never shown as work', () => {
  const items = [work('Stale item', ME), work('Stale loose', null)];
  const sources = [{ failed: true }, { lastGoodAt: NOW - 3 * 60000 - 1 }, { lastGoodAt: null, data: null }];
  for (const source of sources) {
    assert.deepEqual(run({ items, source }).got, ['title', 'Add the print layout.', 0], JSON.stringify(source));
    assert.deepEqual(run({ items, source, me: { taskTitle: '', ...request('Print it.') } }).got, ['request', 'Print it.', 0]);
    assert.deepEqual(run({ items, source, me: { taskTitle: '' } }).got, ['unknown', 'Work not known', 0]);
  }
  assert.equal(run({ items, source: { lastGoodAt: NOW - 3 * 60000 } }).desk.from, 'item');
});

test('a home chat of a bot with no item source: work not known', () => {
  assert.deepEqual(run({ me: { taskTitle: '' }, over: { bot: 'Stranger', botHome: true } }).got, ['unknown', 'Work not known', 0]);
});

test('an item with no chat link never matches an agent with no session id', () => {
  const input = raw({ worktrees: [worktree([agent({ orcaSessionId: undefined })], HOME)], items: [work('Loose', null)] });
  assert.equal(buildModel(input, input.config, NOW).departments[0].desks[0].from, 'bot-item');
});

test('workers keep the old rule', () => {
  assert.deepEqual(run({ over: { bot: 'Keeper' }, me: { parentPaneKey: 'p', taskTitle: '' }, items: [work('Lead item', ME)] }).got, [null, 'Print work', 0]);
});

test('the sidebar marks a last request', () => {
  const { model } = run({ me: { taskTitle: '', ...request('Print the list.') } });
  assert.match(render(model).html, /Print the list\.<\/p><p class="meta">In work 41 min\. Last request\.<\/p>/);
  assert.doesNotMatch(render(run().model).html, /Last request/);
});

// A finished home chat keeps its desk while a worker of its bot is at work.
function chatDone({ items = [], me = {}, source = {} } = {}) {
  const worker = worktree([agent({ orcaSessionId: 'w', paneKey: 'pane-w' })], { bot: 'Keeper' });
  const input = raw({ worktrees: [worktree([agent({ state: 'done', ...me })], HOME), worker], items });
  Object.assign(input.items.Keeper, source);
  const [desk] = buildModel(input, input.config, NOW).homeDesks;
  return [desk.status, desk.from, desk.sentence, desk.more];
}

test('a "Chat done" desk never shows a task title or a last request as its title', () => {
  const chats = [{}, { taskTitle: '', ...request('Print the list.') }, { taskTitle: 'Print it', ...request('Print the list.') }];
  for (const me of chats) {
    assert.deepEqual(chatDone({ me }), ['done', 'none', 'No open work', 0], JSON.stringify(me));
    assert.deepEqual(chatDone({ me, source: { failed: true } }), ['done', 'unknown', 'Work not known', 0], JSON.stringify(me));
  }
});

test('a "Chat done" desk shows the title of an item in progress of its bot', () => {
  assert.deepEqual(chatDone({ items: [work('Mine', ME), work('Mine too', ME, 0)] }), ['done', 'item', 'Mine', 1]);
  assert.deepEqual(chatDone({ items: [work('Loose', 'gone')] }), ['done', 'bot-item', 'Loose', 0]);
  assert.deepEqual(chatDone({ items: [work('Stale', ME)], source: { failed: true } }), ['done', 'unknown', 'Work not known', 0]);
});
