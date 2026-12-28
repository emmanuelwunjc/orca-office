import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLangPoller, line } from '../src/web/poller.mjs';
import { readLang, writeLang } from '../src/web/i18n.mjs';
import { NOW } from './fixtures/make.js';

const ZH = {
  reading: '\u6b63\u5728\u8bfb\u53d6\u3002',
  refused: '\u8bf7\u7528\u5e26\u5bc6\u94a5\u7684\u4e66\u7b7e\u6253\u5f00\u3002',
  unreached: '\u670d\u52a1\u5668\u6ca1\u6709\u54cd\u5e94\u3002',
  error: '\u670d\u52a1\u5668\u8fd4\u56de\u9519\u8bef\u3002',
  agentsErr: '\u8bfb\u53d6\u4ee3\u7406\u5931\u8d25\u3002',
  stale: '\u670d\u52a1\u5668\u6682\u65e0\u65b0\u54cd\u5e94\u3002',
  lastGood: '\u4e0a\u6b21\u6709\u6548\u6570\u636e\uff1a',
  noDataYet: '\u6682\u65e0\u6570\u636e\u3002',
  period: '\u3002',
  month: '\u6708',
  dayUnit: '\u65e5',
};

const defer = () => {
  let resolve;
  let reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
};

test('line() formats all banner states and cross-day timestamps in zh', () => {
  const at = new Date(NOW).toTimeString().slice(0, 5);
  const d = new Date(NOW);
  const crossDay = `${d.getMonth() + 1}${ZH.month}${d.getDate()}${ZH.dayUnit} ${at}`;
  const every = 16000;
  const say = (state, now = NOW) => line(state, now, every, 'zh');
  const good = { answeredAt: NOW, dataAt: NOW, failure: null };

  assert.equal(say(good), null);
  assert.equal(say({ failure: null, answeredAt: null, dataAt: null }), ZH.reading);
  assert.equal(say({ ...good, failure: 'refused' }), `${ZH.refused}${ZH.lastGood}${at}${ZH.period}`);
  assert.equal(say({ failure: 'refused', answeredAt: null, dataAt: null }), ZH.refused);
  assert.equal(say({ ...good, failure: 'unreached' }), `${ZH.unreached}${ZH.lastGood}${at}${ZH.period}`);
  assert.equal(say({ ...good, failure: 'error' }), `${ZH.error}${ZH.lastGood}${at}${ZH.period}`);
  assert.equal(say({ ...good, failure: 'agents' }), `${ZH.agentsErr}${ZH.lastGood}${at}${ZH.period}`);
  assert.equal(say({ failure: 'agents', answeredAt: NOW, dataAt: null }), `${ZH.agentsErr}${ZH.noDataYet}`);
  assert.equal(say(good, NOW + 3 * every), `${ZH.stale}${ZH.lastGood}${at}${ZH.period}`);
  assert.equal(say({ ...good, failure: 'unreached' }, NOW + 86400000), `${ZH.unreached}${ZH.lastGood}${crossDay}${ZH.period}`);
});

test('createLangPoller discards stale reply after reply.text() await and preserves answeredAt and dataAt', async () => {
  const saved = [];
  const shells = [];
  const fragments = [];
  const banners = [];
  const calls = [];
  let clock = NOW;

  const reply1 = defer();
  const body1 = defer();
  const reply2 = defer();
  let n = 0;
  const controller = createLangPoller({
    read: () => 'en',
    write: (l) => saved.push(l),
    getHash: () => '#secret',
    now: () => clock,
    onShell: (l) => shells.push(l),
    onFragment: (html) => { fragments.push(html); return clock; },
    onBanner: (state, l) => banners.push({ state: { ...state }, lang: l }),
    fetchData: (headers) => {
      calls.push(headers);
      n += 1;
      return n === 1 ? reply1.promise : reply2.promise;
    },
  });

  assert.equal(controller.lang, 'en');
  assert.deepEqual(shells, ['en']);

  const p1 = controller.poll();
  assert.deepEqual(calls[0], { 'x-office-key': 'secret', 'x-office-lang': 'en' });
  reply1.resolve({ ok: true, status: 200, headers: { get: () => 'ok' }, text: () => body1.promise });
  await Promise.resolve();
  await Promise.resolve();

  controller.toggle();
  assert.equal(controller.lang, 'zh');
  assert.deepEqual(saved, ['zh']);
  assert.deepEqual(shells, ['en', 'zh']);
  assert.equal(banners.at(-1).lang, 'zh');

  clock = NOW + 1000;
  body1.resolve('<div>stale-en</div>');
  await p1;

  assert.deepEqual(fragments, [], 'stale EN fragment must be discarded');
  assert.equal(controller.state.answeredAt, null, 'discarded reply must not update answeredAt');
  assert.equal(controller.state.dataAt, null, 'discarded reply must not update dataAt');
  assert.equal(calls.length, 2, 'queued ZH refetch must fire immediately');
  assert.deepEqual(calls[1], { 'x-office-key': 'secret', 'x-office-lang': 'zh' });

  clock = NOW + 2000;
  reply2.resolve({ ok: true, status: 200, headers: { get: () => 'ok' }, text: async () => '<div>fresh-zh</div>' });
  await new Promise((ok) => setImmediate(ok));
  assert.deepEqual(fragments, ['<div>fresh-zh</div>']);
  assert.equal(controller.state.answeredAt, NOW + 2000);
  assert.equal(controller.state.dataAt, NOW + 2000);
  assert.equal(controller.state.failure, null);
});

test('createLangPoller fires queued refetch when stale in-flight request fails and handles post-toggle errors', async () => {
  const failReq = defer();
  const recoverReq = defer();
  const calls = [];
  const frags = [];
  let n = 0;
  const controller = createLangPoller({
    initialLang: 'zh',
    write: () => {},
    onFragment: (h) => { frags.push(h); return NOW; },
    fetchData: (headers) => {
      calls.push(headers);
      n += 1;
      return n === 1 ? failReq.promise : recoverReq.promise;
    },
  });

  const pFail = controller.poll();
  controller.toggle();
  failReq.reject(new TypeError('network down'));
  await pFail;

  assert.equal(controller.state.failure, null, 'stale rejection must not set failure');
  assert.equal(calls.length, 2);
  assert.equal(calls[1]['x-office-lang'], 'en');
  recoverReq.resolve({ ok: true, status: 200, headers: { get: () => 'ok' }, text: async () => '<div>ok-en</div>' });
  await new Promise((ok) => setImmediate(ok));
  assert.deepEqual(frags, ['<div>ok-en</div>']);

  const banners = [];
  const frags2 = [];
  const c2 = createLangPoller({
    initialLang: 'en',
    write: () => {},
    onFragment: (h) => { frags2.push(h); return NOW; },
    onBanner: (state, l) => banners.push({ state: { ...state }, lang: l }),
    fetchData: async () => ({ ok: false, status: 500, headers: { get: () => null }, text: async () => '' }),
  });
  c2.toggle();
  await new Promise((ok) => setImmediate(ok));
  assert.equal(c2.lang, 'zh');
  assert.deepEqual(frags2, []);
  assert.equal(banners.at(-1).lang, 'zh');
  assert.equal(banners.at(-1).state.failure, 'error');
});

test('blocked globalThis.localStorage getter falls back to in-memory language without throwing', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new Error('SecurityError: blocked'); },
  });
  try {
    assert.equal(readLang(), 'en');
    assert.equal(writeLang('zh'), false);
    const bare = createLangPoller({});
    assert.equal(bare.lang, 'en');
    bare.toggle();
    assert.equal(bare.lang, 'zh');
    const headers = [];
    const poller = createLangPoller({
      fetchData: async (h) => {
        headers.push(h);
        return { ok: true, status: 200, headers: { get: () => 'ok' }, text: async () => '' };
      },
    });
    assert.equal(poller.lang, 'en');
    poller.toggle();
    assert.equal(poller.lang, 'zh');
    assert.equal(headers.at(-1)['x-office-lang'], 'zh');
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
});
