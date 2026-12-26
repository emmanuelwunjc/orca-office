import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCollector, guard, defaultRun } from '../src/collect.js';
import { fileURLToPath } from 'node:url';
import { NOW, CONFIG, psReply, botsReply, itemsReply, item, worktree, agent } from './fixtures/make.js';

const PS = 'orca worktree ps --limit 2000 --json';
const BOTS = 'orca bot list --json';
const ITEMS = (bot) => `orca bot item list --bot ${bot} --status needs-you,in-progress --limit 100 --json`;

// A fake process runner and file system. `replies` maps a command line to a reply.
function rig(replies = {}, files = { 'config.json': JSON.stringify(CONFIG) }) {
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
  const readText = async (path) => {
    const name = path.replaceAll('\\', '/').replace('/home/x/.orca/office-panel/', '');
    if (!(name in files)) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
    return files[name];
  };
  const collector = createCollector({ run, readText, now: () => clock.at, home: '/home/x' });
  const cycle = async () => { await collector.read(); await collector.settled(); return collector.read(); };
  return { collector, calls, clock, all, cycle, lines: () => calls.map((c) => c.argv.join(' ')) };
}

test('read() answers at once from the cache, settled() waits for item reads that follow the bot list', async () => {
  const r = rig({ [ITEMS('Keeper')]: () => new Promise((ok) => setTimeout(() => ok(itemsReply([item()])), 20)) });
  const first = await r.collector.read();
  assert.equal(first.agents.lastGoodAt, null);
  assert.deepEqual(first.config, CONFIG);
  await r.collector.settled();
  const next = await r.collector.read();
  assert.equal(next.agents.data.worktrees.length, 1);
  assert.equal(next.items.Keeper.data[0].uid, 'abc');
  assert.equal(next.items.Keeper.lastGoodAt, NOW);
});

test('a full read with all pages uses only the three argument patterns', async () => {
  const r = rig({
    [ITEMS('Keeper')]: itemsReply([item()], 'c2'),
    [ITEMS('Keeper') + ' --cursor c2']: itemsReply([item({ uid: 'def' })]),
  });
  const raw = await r.cycle();
  assert.deepEqual(raw.items.Keeper.data.map((i) => i.uid), ['abc', 'def']);
  assert.deepEqual(r.lines().sort(), [ITEMS('Keeper'), ITEMS('Keeper') + ' --cursor c2', BOTS, PS].sort());
  for (const { argv, opts } of r.calls) {
    assert.equal(argv[0], 'orca');
    assert.equal(opts.timeout, 20000);
  }
});

test('the guard refuses each other call before run', async () => {
  let ran = 0;
  const safe = guard(async () => { ran += 1; return ''; });
  const bad = [
    'orca bot item set 1 --status done', 'orca worktree rm x', 'sh -c ls', `${PS} --all`,
    ITEMS('-x'), ITEMS('Keeper') + ' --cursor -y', ITEMS('Keeper') + ' --cursor', BOTS + ' --environment x',
  ];
  for (const line of bad) await assert.rejects(safe(line.split(' '), {}), /not allowed/, line);
  assert.equal(ran, 0);
});

test('a bot name or a cursor that starts with "-" never reaches run', async () => {
  const r = rig({ [BOTS]: botsReply(['-x', 'Keeper']), [ITEMS('Keeper')]: itemsReply([], '-y') });
  const raw = await r.cycle();
  assert.equal(raw.items['-x'].failed, true);
  assert.equal(raw.items.Keeper.failed, true);
  assert.ok(r.lines().every((line) => !line.includes(' -x ') && !line.endsWith(' -y')));
});

test('a cursor that repeats ends the read', async () => {
  const r = rig({ [ITEMS('Keeper')]: itemsReply([], 'c'), [ITEMS('Keeper') + ' --cursor c']: itemsReply([], 'c') });
  assert.equal((await r.cycle()).items.Keeper.failed, true);
});

test('command error, timeout, "ok": false, partial JSON and renamed fields are not a good read', async () => {
  const cases = [
    [PS, new Error('exit 1')], [PS, Object.assign(new Error('timeout'), { killed: true })], [PS, '{"ok": true, "resu'],
    [PS, { ...psReply([]), ok: false }], [PS, { ok: true, result: { trees: [] } }],
    [PS, psReply([{ repo: 'a' }])], [PS, psReply([worktree([{ status: 'working' }])])],
    [BOTS, { ok: true, result: { robots: [] } }], [BOTS, { ok: true, result: { bots: [{ id: 1 }] } }],
    [ITEMS('Keeper'), { ok: true, result: { rows: [] } }], [ITEMS('Keeper'), itemsReply([{ uid: 'a', state: 'x' }])],
  ];
  for (const [line, reply] of cases) {
    const raw = await rig({ [line]: reply }).cycle();
    const source = line === PS ? raw.agents : line === BOTS ? raw.bots : raw.items.Keeper;
    assert.deepEqual([source.failed, source.lastGoodAt, source.data], [true, null, null], JSON.stringify(reply));
  }
});

test('a failed read keeps the last good data', async () => {
  const r = rig();
  await r.cycle();
  r.all[PS] = new Error('exit 1');
  r.clock.at = NOW + 16000;
  const raw = await r.cycle();
  assert.equal(raw.agents.failed, true);
  assert.equal(raw.agents.lastGoodAt, NOW);
  assert.equal(raw.agents.data.worktrees.length, 1);
});

test('each command runs again only after its interval, or after the clock goes back', async () => {
  const r = rig();
  await r.cycle();
  const count = (line) => r.lines().filter((l) => l === line).length;
  r.clock.at = NOW + 15000;
  await r.cycle();
  assert.equal(count(PS), 1);
  r.clock.at = NOW + 61000;
  await r.cycle();
  assert.deepEqual([count(PS), count(ITEMS('Keeper')), count(BOTS)], [2, 2, 1]);
  r.clock.at = NOW - 3600000;
  await r.cycle();
  assert.deepEqual([count(PS), count(ITEMS('Keeper')), count(BOTS)], [3, 3, 2]);
});

test('a command that still runs does not start again, and hides no other data', async () => {
  let release;
  const r = rig({ [PS]: () => new Promise((ok) => { release = () => ok(psReply([])); }) });
  await r.collector.read();
  await new Promise((ok) => setImmediate(ok));
  r.clock.at = NOW + 700000;
  const raw = await r.collector.read();
  assert.equal(raw.items.Keeper.data.length, 1);
  assert.equal(r.lines().filter((l) => l === PS).length, 1);
  release();
  await r.collector.settled();
});

test('a bot that leaves the list leaves the items', async () => {
  const r = rig();
  await r.cycle();
  r.all[BOTS] = botsReply([]);
  r.clock.at = NOW + 600001;
  assert.deepEqual((await r.cycle()).items, {});
});

test('config errors and progress files', async () => {
  for (const files of [{}, { 'config.json': '{bad' }, { 'config.json': '[]' }, { 'config.json': '{"progress": "x"}' }]) {
    assert.ok((await rig({}, files).collector.read()).config.error, JSON.stringify(files));
  }
  const r = rig({}, { 'config.json': JSON.stringify(CONFIG), 'progress/Year Book.json': '{}' });
  assert.deepEqual((await r.collector.read()).progress, { Lighthouse: null, 'Year Book': '{}' });
  await r.collector.settled();
});

test('the default run finds orca on PATH and reads real files', { skip: process.platform === 'win32' }, async () => {
  const home = mkdtempSync(join(tmpdir(), 'panel-'));
  mkdirSync(join(home, '.orca/office-panel'), { recursive: true });
  writeFileSync(join(home, '.orca/office-panel/config.json'), JSON.stringify(CONFIG));
  writeFileSync(join(home, 'orca'), `#!/bin/sh\ncase "$1 $2" in "worktree ps") echo '${JSON.stringify(psReply([]))}';; "bot list") echo '${JSON.stringify(botsReply([]))}';; esac\n`);
  chmodSync(join(home, 'orca'), 0o755);
  const before = process.env.PATH;
  process.env.PATH = `${home}:/bin:/usr/bin`;
  try {
    const collector = createCollector({ home });
    await collector.read();
    await collector.settled();
    const raw = await collector.read();
    assert.deepEqual(raw.agents.data.worktrees, []);
    assert.deepEqual(raw.config, CONFIG);
  } finally {
    process.env.PATH = before;
  }
});

test('source scan: one place for child_process, http and fetch each, no other host, no eval', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const files = ['src', 'plugin'].filter((d) => existsSync(join(root, d)))
    .flatMap((d) => readdirSync(join(root, d), { recursive: true }).map((f) => join(d, f).replaceAll('\\', '/')))
    .filter((f) => /\.(c|m)?js$|\.html$/.test(f));
  assert.ok(files.includes('src/collect.js'));
  assert.ok(files.includes('src/web/server.js'));
  const imports = (names) => new RegExp(`(from|import|require)\\s*\\(?\\s*['"\`](node:)?(${names})(/[^'"\`]*)?['"\`]`);
  for (const file of files) {
    const text = readFileSync(join(root, file), 'utf8');
    if (file !== 'src/collect.js') assert.doesNotMatch(text, /child_process/, file);
    assert.doesNotMatch(text, imports('https|http2|net|dns'), file);
    if (file !== 'src/web/server.js') assert.doesNotMatch(text, imports('http'), file);
    if (file !== 'src/web/client.js') assert.doesNotMatch(text, /fetch\(/, file);
    if (file.startsWith('src/web/')) assert.doesNotMatch(text, /https?:\/\/(?!127\.0\.0\.1:)/, file);
    assert.doesNotMatch(text, /WebSocket|eval\(|(?<!function )createCollector\(\{\s*run/, file);
  }
});

test('a command that ignores the stop signal is killed at the time limit', { skip: process.platform === 'win32' }, async () => {
  const home = mkdtempSync(join(tmpdir(), 'panel-'));
  writeFileSync(join(home, 'orca'), "#!/bin/sh\ntrap '' TERM\nsleep 5 >/dev/null 2>&1\necho done\n");
  chmodSync(join(home, 'orca'), 0o755);
  const before = process.env.PATH;
  process.env.PATH = `${home}:/bin:/usr/bin`;
  try {
    const started = Date.now();
    await assert.rejects(defaultRun(['orca'], { timeout: 300 }));
    assert.ok(Date.now() - started < 3000);
  } finally {
    process.env.PATH = before;
  }
});

test('item pages have an upper limit, then the read fails', async () => {
  let page = 0;
  const calls = [];
  const run = async (argv) => {
    if (argv[2] === 'list') return JSON.stringify(botsReply());
    if (argv[1] === 'worktree') return JSON.stringify(psReply([]));
    calls.push(argv);
    page += 1;
    return JSON.stringify(itemsReply([], page < 500 ? `c${page}` : undefined));
  };
  const collector = createCollector({ run, readText: async () => '{}', home: '/home/x' });
  await collector.read();
  await collector.settled();
  assert.equal((await collector.read()).items.Keeper.failed, true);
  assert.equal(calls.length, 50);
});
