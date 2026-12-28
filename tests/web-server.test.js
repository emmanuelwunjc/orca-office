import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { createCollector } from '../src/collect.js';
import { createOfficeServer } from '../src/web/server.js';
import { page } from '../src/web/page.js';
import { NOW, CONFIG, OTHER, NOT_READ, PAIRED_BOT, psReply, botsReply, itemsReply, item, worktree, agent } from './fixtures/make.js';

const KEY = 'ab'.repeat(32);

// A real server and collector on a free port, with a fake `orca`.
async function rig(t, { replies = {}, shown = page } = {}) {
  const clock = { at: NOW };
  const calls = [];
  const logs = [];
  const all = { 'worktree ps': psReply([worktree([agent()])]), 'bot list': botsReply(), 'bot item': itemsReply([item()]), ...replies };
  const run = async (argv) => {
    calls.push(argv.slice(1, 3).join(' '));
    const reply = await all[calls.at(-1)];
    if (reply instanceof Error) throw reply;
    return JSON.stringify(reply);
  };
  const collector = createCollector({ run, readText: async () => JSON.stringify(CONFIG), now: () => clock.at, home: '/home/x' });
  const server = await createOfficeServer({ collector, page: shown, now: () => clock.at, port: 0, key: KEY, log: (line) => logs.push(line) }).listen();
  t.after(() => server.close());
  const { port } = server.address();
  const get = (path = '/data', headers = { 'x-office-key': KEY }, method = 'GET') => new Promise((ok, fail) => {
    request({ host: '127.0.0.1', port, path, method, headers, agent: false }, (res) => {
      let body = '';
      res.on('data', (part) => { body += part; }).on('end', () => ok({ status: res.statusCode, headers: res.headers, body }));
    }).on('error', fail).end();
  });
  return { server, port, get, clock, calls, logs, all };
}

test('listens on 127.0.0.1 only, and refuses an empty key', async (t) => {
  const r = await rig(t);
  assert.equal(r.server.address().address, '127.0.0.1');
  assert.throws(() => createOfficeServer({ collector: {}, page, port: 0, key: '' }));
});

test('/data needs the key; a 403 causes no orca run', async (t) => {
  const r = await rig(t);
  const wrong = [undefined, '', '0'.repeat(64), KEY.slice(1), `${KEY}0`, 'é'.repeat(64)];
  for (const key of wrong) assert.equal((await r.get('/data', key === undefined ? {} : { 'x-office-key': key })).status, 403, String(key));
  assert.deepEqual(r.calls, []);
  const good = await r.get();
  assert.deepEqual([good.status, good.headers['x-office-agents']], [200, 'ok']);
  assert.match(good.body, /Add the print layout/, 'not one poll behind');
  assert.match(good.body, /Title of the page/, 'the item reads are in the first answer');
});

test('Host, Origin and Sec-Fetch-Site rules', async (t) => {
  const r = await rig(t);
  const own = `http://127.0.0.1:${r.port}`;
  const status = async (path, over) => (await r.get(path, { 'x-office-key': KEY, ...over })).status;
  for (const host of ['other.example', `localhost:${r.port}`, '127.0.0.1', `[::1]:${r.port}`]) assert.equal(await status('/', { host }), 403, host);
  for (const origin of ['http://other.example', 'null', `http://localhost:${r.port}`, `https://127.0.0.1:${r.port}`]) {
    assert.equal(await status('/data', { origin }), 403, origin);
    assert.equal(await status('/', { origin }), 403, origin);
  }
  for (const site of ['cross-site', 'same-site']) assert.equal(await status('/data', { 'sec-fetch-site': site }), 403, site);
  assert.deepEqual(r.calls, []);
  for (const over of [{ origin: own }, { 'sec-fetch-site': 'same-origin' }, { 'sec-fetch-site': 'none' }]) assert.equal(await status('/data', over), 200);
  assert.equal(await status('/', { 'sec-fetch-site': 'cross-site' }), 200, 'a link to the page works');
});

test('each other path or method: 404', async (t) => {
  const r = await rig(t);
  for (const [path, method] of [['/x', 'GET'], ['/data?a=1', 'GET'], ['//data', 'GET'], ['/../data', 'GET'], ['/', 'POST'], ['/data', 'POST'], ['/', 'HEAD'], ['/data', 'OPTIONS']]) {
    assert.equal((await r.get(path, { 'x-office-key': KEY }, method)).status, 404, `${method} ${path}`);
  }
  assert.deepEqual(r.calls, []);
});

test('the static parts hold no data and start no read; each reply has the safety headers', async (t) => {
  const r = await rig(t);
  const replies = [
    await r.get('/', {}),
    await r.get('/app.css', {}),
    await r.get('/app.js', {}),
    await r.get('/tie.mjs', {}),
    await r.get('/poller.mjs', {}),
    await r.get('/i18n.mjs', {}),
    await r.get('/i18n-dict.mjs', {}),
  ];
  assert.deepEqual(replies.map((x) => [x.status, x.headers['content-type'].split(';')[0]]),
    [[200, 'text/html'], [200, 'text/css'], [200, 'text/javascript'], [200, 'text/javascript'], [200, 'text/javascript'], [200, 'text/javascript'], [200, 'text/javascript']]);
  assert.deepEqual(r.calls, []);
  replies.push(await r.get(), await r.get('/x'), await r.get('/data', {}));
  for (const { headers, body } of replies) {
    assert.equal(headers['cache-control'], 'no-store');
    assert.equal(headers['x-content-type-options'], 'nosniff');
    assert.equal(headers['cross-origin-resource-policy'], 'same-origin');
    assert.equal(headers['content-security-policy'], "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    assert.equal(headers['access-control-allow-origin'], undefined);
    assert.ok(!(JSON.stringify(headers) + body).includes(KEY));
  }
  assert.ok(replies.slice(0, 7).every((x) => !x.body.includes('Add the print layout')));
  assert.deepEqual(r.logs, []);
});

test('/data honors x-office-lang, defaults invalid values to en, and shares one collector run across EN and ZH', async (t) => {
  let release;
  const r = await rig(t, { replies: { 'worktree ps': new Promise((ok) => { release = ok; }) } });
  const enReq = r.get('/data', { 'x-office-key': KEY, 'x-office-lang': 'en' });
  const zhReq = r.get('/data', { 'x-office-key': KEY, 'x-office-lang': 'zh' });
  const badReq = r.get('/data', { 'x-office-key': KEY, 'x-office-lang': 'fr' });
  setTimeout(() => release(psReply([worktree([agent()])])), 50);
  const [enRes, zhRes, badRes] = await Promise.all([enReq, zhReq, badReq]);
  assert.deepEqual([enRes.status, zhRes.status, badRes.status], [200, 200, 200]);
  assert.equal(r.calls.filter((c) => c === 'worktree ps').length, 1);
  assert.match(enRes.body, /Waits for you \(/);
  assert.ok(zhRes.body.includes('\u7b49\u5f85\u4f60\u5904\u7406\uff08'));
  assert.match(badRes.body, /Waits for you \(/);
  assert.equal((await r.get('/data?a=1', { 'x-office-key': KEY, 'x-office-lang': 'zh' })).status, 404);
});

test('ten requests at the same time cause one worktree ps run', async (t) => {
  let release;
  const r = await rig(t, { replies: { 'worktree ps': new Promise((ok) => { release = ok; }) } });
  const ten = Array.from({ length: 10 }, () => r.get());
  setTimeout(() => release(psReply([])), 100);
  assert.deepEqual((await Promise.all(ten)).map((x) => x.status), Array(10).fill(200));
  assert.equal(r.calls.filter((c) => c === 'worktree ps').length, 1);
});

test('a failed read after a good read keeps the old time and marks the source old', async (t) => {
  const r = await rig(t);
  await r.get();
  r.all['worktree ps'] = new Error('exit 1');
  r.clock.at = NOW + 16000;
  const reply = await r.get();
  assert.deepEqual([reply.status, reply.headers['x-office-agents']], [200, 'failed']);
  assert.ok(reply.body.includes(`agents: Old data, from ${new Date(NOW).toTimeString().slice(0, 5)}`));
});

test('a failed first read says there is no data', async (t) => {
  const r = await rig(t, { replies: { 'worktree ps': new Error('exit 1') } });
  const reply = await r.get();
  assert.deepEqual([reply.status, reply.headers['x-office-agents']], [200, 'failed']);
  assert.match(reply.body, /agents: Not read/);
  const none = await rig(t, { replies: { 'worktree ps': new Error('x'), 'bot list': new Error('x') } });
  assert.match((await none.get()).body, /No data yet/);
});

test('a build error gives a fixed 500, and the next request tries again', async (t) => {
  let broken = true;
  const shown = { ...page, fragment: (model) => { if (broken) throw new Error(`agent text ${KEY}`); return page.fragment(model); } };
  const r = await rig(t, { shown });
  const bad = await r.get();
  assert.deepEqual([bad.status, bad.body], [500, 'The page cannot be made.\n']);
  assert.deepEqual(r.logs, ['office-web: a page build failed.']);
  broken = false;
  assert.equal((await r.get()).status, 200);
});

test('/data finishes and shows this computer when a remote worktree read and remote item read never end', async (t) => {
  const never = new Promise(() => {});
  const run = async (argv) => {
    if (argv.includes('--environment')) return never;
    if (argv[1] === 'worktree') return JSON.stringify(psReply([worktree([agent()])], NOT_READ));
    if (argv[2] === 'list') return JSON.stringify(botsReply(['Keeper', PAIRED_BOT]));
    return JSON.stringify(itemsReply([item()]));
  };
  const collector = createCollector({ run, readText: async () => JSON.stringify(CONFIG), now: () => NOW, home: '/home/x' });
  const server = await createOfficeServer({ collector, page, now: () => NOW, port: 0, key: KEY }).listen();
  t.after(() => server.close());
  const { port } = server.address();
  const reply = await new Promise((ok, fail) => {
    request({ host: '127.0.0.1', port, path: '/data', method: 'GET', headers: { 'x-office-key': KEY }, agent: false }, (res) => {
      let body = '';
      res.on('data', (part) => { body += part; }).on('end', () => ok({ status: res.statusCode, body }));
    }).on('error', fail).end();
  });
  assert.equal(reply.status, 200);
  assert.match(reply.body, /Add the print layout/);
  assert.match(reply.body, /office-pc<\/bdi> is not read/);
});
