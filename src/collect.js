// Runs the read-only orca commands, reads the local files, and keeps the last good reply of each source.
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const INTERVALS = Object.freeze({ agents: 15000, bots: 600000, items: 60000 });
const TIMEOUT = 20000;
const MAX_PAGES = 50; // 100 items on each page
const MAX_BUFFER = 16 * 1024 * 1024;
const APP_ORCA = '/Applications/Orca.app/Contents/Resources/bin/orca';

// The only commands that can run. VALUE is one element that does not start with "-".
const VALUE = null;
const PS = Object.freeze(['orca', 'worktree', 'ps', '--limit', '2000', '--json']);
const BOTS = Object.freeze(['orca', 'bot', 'list', '--json']);
const ITEMS = Object.freeze(['orca', 'bot', 'item', 'list', '--bot', VALUE, '--status', 'needs-you,in-progress', '--limit', '100', '--json']);
const ALLOWED = Object.freeze([PS, BOTS, ITEMS, Object.freeze([...ITEMS, '--cursor', VALUE])]);

const isValue = (v) => typeof v === 'string' && v !== '' && !v.startsWith('-');

export function guard(run) {
  return async (argv, opts) => {
    const ok = ALLOWED.some((pattern) => pattern.length === argv.length
      && pattern.every((part, i) => (part === VALUE ? isValue(argv[i]) : part === argv[i])));
    if (!ok) throw new Error('command not allowed');
    return run(argv, opts);
  };
}

function exec(file, args, opts) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { ...opts, maxBuffer: MAX_BUFFER, killSignal: 'SIGKILL' }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
  });
}

export async function defaultRun([name, ...args], opts) {
  try {
    return await exec(name, args, opts);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return exec(APP_ORCA, args, opts);
  }
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const has = (key) => (v) => isObject(v) && typeof v[key] === 'string';

function goodResult(stdout, isGood) {
  const reply = JSON.parse(stdout);
  if (reply?.ok !== true || !isObject(reply.result) || !isGood(reply.result)) throw new Error('not a good read');
  return reply.result;
}

const goodPs = (r) => Array.isArray(r.worktrees)
  && r.worktrees.every((w) => Array.isArray(w?.agents) && w.agents.every(has('state')));
const goodBots = (r) => Array.isArray(r.bots) && r.bots.every(has('name'));
const goodItems = (r) => Array.isArray(r.items) && r.items.every(has('status'));

const CONFIG_SHAPE = {
  quiet_minutes: (v) => Number.isFinite(v),
  departments: (v) => Array.isArray(v) && v.every((s) => typeof s === 'string'),
  progress: (v) => Array.isArray(v) && v.every((s) => typeof s === 'string'),
  ticketPrefixes: (v) => Array.isArray(v) && v.every((s) => typeof s === 'string' && s !== ''),
  bots: (v) => isObject(v) && Object.values(v).every((s) => typeof s === 'string'),
  titleWords: (v) => isObject(v) && Object.values(v).every((s) => typeof s === 'string'),
  projects: (v) => isObject(v) && Object.values(v).every((s) => typeof s === 'string'),
};

async function readConfig(readText, dir) {
  let text;
  try {
    text = await readText(join(dir, 'config.json'));
  } catch {
    return { error: 'The config file cannot be read.' };
  }
  try {
    const config = JSON.parse(text);
    const good = isObject(config)
      && Object.entries(CONFIG_SHAPE).every(([key, check]) => config[key] === undefined || check(config[key]));
    if (good) return config;
  } catch {
    // Same answer as a wrong shape.
  }
  return { error: 'The config file is not valid.' };
}

const newSource = () => ({ lastRun: null, lastGoodAt: null, failed: false, data: null, running: null });
const snapshot = ({ lastGoodAt, failed, data }) => ({ lastGoodAt, failed, data });

export function createCollector({
  run = defaultRun,
  readText = (path) => readFile(path, 'utf8'),
  now = Date.now,
  home = homedir(),
} = {}) {
  const dir = join(home, '.orca', 'office-panel');
  const safeRun = guard(run);
  const running = new Set();
  const agents = newSource();
  const bots = newSource();
  const items = new Map();

  const call = async (argv, isGood) => goodResult(await safeRun([...argv], { timeout: TIMEOUT }), isGood);

  function start(source, interval, load) {
    const age = now() - source.lastRun;
    if (source.running || (source.lastRun !== null && age >= 0 && age <= interval)) return;
    source.lastRun = now();
    const job = load()
      .then((data) => Object.assign(source, { data, lastGoodAt: now(), failed: false }),
        () => { source.failed = true; })
      .finally(() => { source.running = null; running.delete(job); });
    source.running = job;
    running.add(job);
  }

  async function loadItems(bot) {
    const all = [];
    const seen = new Set();
    let cursor = null;
    do {
      if (seen.size >= MAX_PAGES) throw new Error('too many pages');
      const argv = ITEMS.map((part) => (part === VALUE ? bot : part));
      if (cursor !== null) argv.push('--cursor', cursor);
      const result = await call(argv, goodItems);
      all.push(...result.items);
      cursor = result.nextCursor ?? null;
      if (seen.has(cursor)) throw new Error('the cursor repeats');
      if (cursor !== null) seen.add(cursor);
    } while (cursor !== null);
    return all;
  }

  function startItems() {
    for (const [bot, source] of items) start(source, INTERVALS.items, () => loadItems(bot));
  }

  async function loadBots() {
    const result = await call(BOTS, goodBots);
    const names = new Set(result.bots.map((bot) => bot.name));
    for (const name of items.keys()) if (!names.has(name)) items.delete(name);
    for (const name of names) if (!items.has(name)) items.set(name, newSource());
    startItems(); // inside this job, so settled() also waits for these reads
    return result;
  }

  async function read() {
    const config = await readConfig(readText, dir);
    const progress = Object.fromEntries(await Promise.all((config.progress ?? []).map(async (name) => [
      name, await readText(join(dir, 'progress', `${name}.json`)).catch(() => null),
    ])));
    start(agents, INTERVALS.agents, () => call(PS, goodPs));
    start(bots, INTERVALS.bots, loadBots);
    startItems();
    return {
      config,
      agents: snapshot(agents),
      bots: snapshot(bots),
      items: Object.fromEntries([...items].map(([name, source]) => [name, snapshot(source)])),
      progress,
    };
  }

  async function settled() {
    while (running.size) await Promise.all(running);
  }

  return { read, settled };
}
