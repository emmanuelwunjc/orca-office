import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import activate from '../plugin/worker.js';
import { next, START } from '../plugin/panel.js';
import { NOW, CONFIG, OTHER, NOT_READ, OTHER_PS, raw, psReply, botsReply, itemsReply, agent, worktree } from './fixtures/make.js';
import { PS, BOTS, ITEMS, flush, rig } from './fixtures/rig.js';

// A fake `orca` object and a fake collector: no command runs.
function worker(read) {
  const handlers = new Map();
  let made = 0;
  activate({ panels: { handle: (name, fn) => handlers.set(name, fn) } }, () => { made += 1; return { read }; });
  return { read: () => handlers.get('panel.read')(), made: () => made };
}

test('panel.read returns { html, css } and keeps one collector', async () => {
  const w = worker(async () => raw({ worktrees: [worktree([agent()])], config: CONFIG }));
  const reply = await w.read();
  await w.read();
  assert.deepEqual(Object.keys(reply), ['html', 'css']);
  assert.match(reply.html, /Add the print layout/);
  assert.equal(w.made(), 1);
});

test('an error keeps a plain message', async () => {
  const w = worker(async () => { throw new Error('ENOENT /home/x/secret'); });
  await assert.rejects(w.read(), { message: 'The panel cannot read the data.' });
});

test('a panel refresh during the bot list read of a newly paired computer does not show an exact count', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  let finishBots;
  const r = rig({ [`${PS} --environment ${OTHER}`]: OTHER_PS, [ITEMS('Keeper')]: itemsReply([]) });
  const w = worker(r.collector.read);
  await w.read();
  await r.collector.settled();
  assert.match((await w.read()).html, /Waits for you \(0\)/);

  r.all[PS] = psReply([worktree([agent()])], NOT_READ);
  r.all[BOTS] = () => new Promise((ok) => { finishBots = () => ok(botsReply()); });
  t.mock.timers.setTime(NOW + 16000);
  r.clock.at = NOW + 16000;
  await w.read(); // starts the read that finds the new computer
  await flush();
  const during = (await w.read()).html;
  assert.equal(typeof finishBots, 'function', 'the bot list read is in flight');
  assert.doesNotMatch(during, /Waits for you \(0\)/);
  assert.match(during, /Some data was not read/);

  finishBots(); // the new computer has no bots
  await r.collector.settled();
  assert.match((await w.read()).html, /Waits for you \(0\)/);
});

const run = (events) => events.reduce((out, [reply, at = NOW]) => next(out.state, reply, at), { state: START });
const page = (html) => ({ html, css: 'body {}' });

test('one request at a time', () => {
  const first = run([[null]]);
  assert.equal(first.ask, true);
  assert.equal(next(first.state, null, NOW + 15000).ask, false);
  for (const reply of [page('a'), { error: true }]) {
    assert.equal(run([[null], [reply], [null, NOW + 15000]]).ask, true);
  }
});

test('no change for the same HTML', () => {
  assert.equal(run([[null], [page('a')]]).html, 'a');
  assert.equal(run([[null], [page('a')], [null], [page('a')]]).html, null);
  assert.equal(run([[null], [page('a')], [null], [page('b')]]).html, 'b');
});

test('open blocks stay open', () => {
  const events = [[{ toggle: 'Build', open: true }], [{ toggle: 'Review', open: true }], [page('a')], [{ toggle: 'Review', open: false }], [page('b')]];
  assert.deepEqual(run(events).open, ['Build']);
  assert.deepEqual(run([[{ toggle: 'QA', open: true }], [{ saved: ['Build', 'QA'] }]]).open, ['QA', 'Build']);
});

test('"Old data" after 60 s with no good answer, and after a clock that goes back', () => {
  const answered = [[null], [page('a')]];
  const old = `Old data, from ${new Date(NOW).toTimeString().slice(0, 5)}`;
  assert.equal(run([...answered, [null, NOW + 59000]]).old, null);
  assert.equal(run([...answered, [null, NOW + 60000]]).old, old);
  assert.equal(run([...answered, [{ error: true }, NOW + 61000]]).old, old);
  assert.equal(run([...answered, [null, NOW - 1000]]).old, old);
  assert.equal(run([...answered, [{ error: true }, NOW + 61000], [page('a'), NOW + 75000]]).old, null);
  assert.equal(run([[null], [{ error: true }, NOW + 90000]]).old, null, 'no first answer: the page keeps "Not read"');
});

test('the panel page says "Not read" first, is light, and loads its script', () => {
  const html = readFileSync(new URL('../plugin/panel.html', import.meta.url), 'utf8');
  assert.match(html, /Not read/);
  assert.match(html, /color-scheme: light/);
  assert.match(html, /<script type="module" src="panel\.js"><\/script>/);
});

test('the manifest asks for storage only', () => {
  const manifest = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8'));
  assert.deepEqual([manifest.id, manifest.execution, manifest.main], ['office-panel', 'trusted-worker', 'plugin/worker.js']);
  assert.deepEqual(manifest.capabilities, [{ kind: 'storage:own' }]);
  assert.equal(manifest.contributes.panels.length, 1);
});
