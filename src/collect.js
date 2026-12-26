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

// The only commands that can run. VALUE is a non-empty string that does not start with "-".
// ENV is a VALUE that is not blank and not "local".
const VALUE = Symbol('value');
const ENV = Symbol('env');
const PS = Object.freeze(['orca', 'worktree', 'ps', '--limit', '2000', '--json']);
const BOTS = Object.freeze(['orca', 'bot', 'list', '--json']);
const ITEMS = Object.freeze(['orca', 'bot', 'item', 'list', '--bot', VALUE, '--status', 'needs-you,in-progress', '--limit', '100', '--json']);
const ALLOWED = Object.freeze([
  PS,
  Object.freeze([...PS, '--environment', ENV]),
  BOTS,
  ITEMS,
  Object.freeze([...ITEMS, '--cursor', VALUE]),
  Object.freeze([...ITEMS, '--environment', ENV]),
  Object.freeze([...ITEMS, '--cursor', VALUE, '--environment', ENV]),
]);

const isValue = (v) => typeof v === 'string' && v !== '' && !v.startsWith('-');
const isEnv = (v) => isValue(v) && v.trim() !== '' && v !== 'local';

// "--environment Name" or "--environment 'Sam'\''s Mac'" gives the unquoted computer name.
export function parseSelector(selector) {
  if (typeof selector !== 'string' || !selector.startsWith('--environment ')) return null;
  let name = selector.slice('--environment '.length);
  if (name.length >= 2 && name.startsWith("'") && name.endsWith("'")) {
    name = name.slice(1, -1).replaceAll("'\\''", "'");
  }
  return name.trim() !== '' ? name : null;
}

export function guard(run) {
  return async (argv, opts) => {
    const ok = ALLOWED.some((pattern) => pattern.length === argv.length && pattern.every((part, i) => (
      part === VALUE ? isValue(argv[i]) : part === ENV ? isEnv(argv[i]) : part === argv[i]
    )));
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
  const hosts = new Map();
  const hostItems = new Map();
  const removedHosts = new Set(); // removed computers hidden from cached bot list until next bot read
  let knownHosts = null; // computers from the last good, complete read of this computer

  const call = async (argv, isGood) => goodResult(await safeRun([...argv], { timeout: TIMEOUT }), isGood);

  function start(source, interval, load, wait = true) {
    const age = now() - source.lastRun;
    if (source.running || (source.lastRun !== null && age >= 0 && age <= interval)) return;
    source.lastRun = now();
    const job = load()
      .then((data) => Object.assign(source, { data, lastGoodAt: now(), failed: false }),
        () => { source.failed = true; })
      .finally(() => { source.running = null; if (wait) running.delete(job); });
    source.running = job;
    if (wait) running.add(job);
  }

  async function loadItems(bot, env = null) {
    const all = [];
    const seen = new Set();
    let cursor = null;
    do {
      if (seen.size >= MAX_PAGES) throw new Error('too many pages');
      const argv = ITEMS.map((part) => (part === VALUE ? bot : part));
      if (cursor !== null) argv.push('--cursor', cursor);
      if (env !== null) argv.push('--environment', env);
      const result = await call(argv, goodItems);
      all.push(...result.items);
      cursor = result.nextCursor ?? null;
      if (seen.has(cursor)) throw new Error('the cursor repeats');
      if (cursor !== null) seen.add(cursor);
    } while (cursor !== null);
    return all;
  }

  const startItems = () => {
    for (const [bot, source] of items) start(source, INTERVALS.items, () => loadItems(bot));
  };
  const startHostItems = () => {
    for (const map of hostItems.values()) {
      for (const [bot, entry] of map) start(entry.source, INTERVALS.items, () => loadItems(bot, entry.on), false);
    }
  };
  const startHosts = () => {
    for (const [name, source] of hosts) {
      start(source, INTERVALS.agents, async () => {
        const result = await call([...PS, '--environment', name], goodPs);
        // If this computer was in cached unreachable, wake up the bot list and item reads right away.
        const wasOff = Array.isArray(bots.data?.unreachable) && bots.data.unreachable.some((h) => h?.name === name);
        if (hosts.get(name) === source && wasOff) {
          bots.lastRun = null;
          const map = hostItems.get(name);
          if (map) {
            for (const entry of map.values()) entry.source.lastRun = null;
            startHostItems();
          }
        }
        return result;
      }, false);
    }
  };

  async function loadAgents() {
    const result = await call(PS, goodPs);
    if (result.truncated === false && Array.isArray(result.hostScope?.omittedHostIds)) {
      const hadKnown = knownHosts !== null;
      const omittedIds = new Set(result.hostScope.omittedHostIds);
      const next = new Set();
      for (const entry of Array.isArray(result.hostScope?.omittedHostSelectors) ? result.hostScope.omittedHostSelectors : []) {
        if (!omittedIds.has(entry?.hostId)) continue;
        const name = parseSelector(entry?.selector);
        if (isEnv(name)) next.add(name);
      }
      let added = false;
      for (const name of hosts.keys()) {
        if (!next.has(name)) { hosts.delete(name); removedHosts.add(name); }
      }
      for (const name of next) {
        removedHosts.delete(name);
        if (!hosts.has(name)) {
          hosts.set(name, newSource());
          if (hadKnown) added = true;
        }
      }
      knownHosts = next;
      for (const host of hostItems.keys()) if (!next.has(host)) hostItems.delete(host);
      startHosts();
      // A newly paired or re-paired computer needs a fresh bot list so its item sources are created.
      if (added) {
        bots.lastRun = null;
        start(bots, INTERVALS.bots, loadBots);
      }
    }
    return result;
  }

  async function loadBots() {
    const result = await call(BOTS, goodBots);
    removedHosts.clear();
    const unreachableNames = new Set(Array.isArray(result.unreachable)
      ? result.unreachable.map((h) => h?.name).filter((n) => typeof n === 'string') : []);
    const localNames = new Set();
    const remoteByHost = new Map();
    for (const bot of result.bots) {
      if ((bot?.server ?? null) === null) {
        localNames.add(bot.name);
        continue;
      }
      const host = typeof bot.server?.name === 'string' && bot.server.name.trim() !== '' ? bot.server.name : 'name not known';
      if (knownHosts !== null && !knownHosts.has(host)) continue;
      if (!remoteByHost.has(host)) remoteByHost.set(host, new Map());
      remoteByHost.get(host).set(bot.name, typeof bot.server?.on === 'string' ? bot.server.on : '');
    }
    for (const name of items.keys()) if (!localNames.has(name)) items.delete(name);
    for (const name of localNames) if (!items.has(name)) items.set(name, newSource());
    // Keep cached item sources for a paired computer that is only temporarily in unreachable.
    for (const host of hostItems.keys()) {
      const stillOff = unreachableNames.has(host) && (knownHosts === null || knownHosts.has(host));
      if (!remoteByHost.has(host) && !stillOff) hostItems.delete(host);
    }
    for (const [host, botMap] of remoteByHost) {
      if (!hostItems.has(host)) hostItems.set(host, new Map());
      const cur = hostItems.get(host);
      for (const name of cur.keys()) if (!botMap.has(name)) cur.delete(name);
      for (const [name, on] of botMap) {
        if (cur.has(name)) cur.get(name).on = on;
        else cur.set(name, { source: newSource(), on });
      }
    }
    startItems(); // inside this job, so settled() also waits for local item reads
    startHostItems(); // background only: settled() never waits for remote item reads
    return result;
  }

  function snapshotBots() {
    const snap = snapshot(bots);
    if (!removedHosts.size || !snap.data) return snap;
    return {
      ...snap,
      data: {
        ...snap.data,
        bots: snap.data.bots.filter((b) => !removedHosts.has(b?.server?.name)),
        ...(Array.isArray(snap.data.unreachable)
          ? { unreachable: snap.data.unreachable.filter((h) => !removedHosts.has(h?.name)) }
          : {}),
      },
    };
  }

  async function read() {
    const config = await readConfig(readText, dir);
    const progress = Object.fromEntries(await Promise.all((config.progress ?? []).map(async (name) => [
      name, await readText(join(dir, 'progress', `${name}.json`)).catch(() => null),
    ])));
    start(agents, INTERVALS.agents, loadAgents);
    start(bots, INTERVALS.bots, loadBots);
    startItems();
    startHosts();
    startHostItems();
    return {
      config,
      agents: snapshot(agents),
      bots: snapshotBots(),
      items: Object.fromEntries([...items].map(([name, source]) => [name, snapshot(source)])),
      hosts: Object.fromEntries([...hosts].map(([name, source]) => [name, snapshot(source)])),
      hostItems: Object.fromEntries([...hostItems].map(([host, map]) => [
        host,
        Object.fromEntries([...map].map(([name, { source }]) => [name, snapshot(source)])),
      ])),
      progress,
    };
  }

  async function settled() {
    while (running.size) await Promise.all(running);
  }

  return { read, settled };
}
