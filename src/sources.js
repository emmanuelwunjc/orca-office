// Pure helper for src/model.js: normalizes sources, paired computers and bot identity across hosts.
// Keeps multi-host source status ("off", "not read", "old", "list not complete") and bot ownership in one place.
import { INTERVALS, parseSelector } from './collect.js';

export const STATES = ['working', 'waiting', 'blocked', 'done'];
const ITEM_STATES = ['needs_you', 'in_progress'];

const text = (v) => (typeof v === 'string' && v.trim() !== '' ? v : null);
const list = (v) => (Array.isArray(v) ? v : []);
// A value that is not a string is never a key: it must not stop the full page.
const own = (map, key) => (map && typeof key === 'string' && Object.hasOwn(map, key) ? map[key] : undefined);

export const botId = (host, name) => (text(name) ? JSON.stringify([host ?? null, name]) : null);
export const paneId = (host, key) => (text(key) ? JSON.stringify([host ?? null, key]) : null);
export const sessionId = (host, id) => (text(id) ? JSON.stringify([host ?? null, id]) : null);
export const deskKey = (host, agent) => {
  const id = text(agent.orcaSessionId) ?? text(agent.paneKey);
  return id ? (host === null ? id : `host:${encodeURIComponent(host)}:${id}`) : null;
};

// "--environment Name" gives "Name". An id is never shown.
const computerName = (ps, id) => {
  const selector = list(ps.hostScope?.omittedHostSelectors).find((s) => s?.hostId === id)?.selector;
  return parseSelector(selector) ?? 'name not known';
};

export function sourceRow(name, source, interval, now, complete) {
  const { lastGoodAt, failed } = source;
  const age = now - lastGoodAt;
  const old = lastGoodAt !== null && (failed || age < 0 || age > 3 * interval);
  const note = lastGoodAt === null ? 'not read' : old ? 'old' : complete ? null : 'list not complete';
  return { name, ok: lastGoodAt !== null && !old, lastGoodAt, note };
}

// One row for each paired computer. A good, complete, current read wins over a stale "unreachable"
// entry from the cached bot list. Otherwise "off" wins over old or missing data, and "not read"
// applies before the first reply.
function hostEntry(name, source, now, isOff) {
  const { lastGoodAt, failed, data } = source ?? { lastGoodAt: null, failed: false, data: null };
  const age = now - lastGoodAt;
  const old = lastGoodAt !== null && (failed || age < 0 || age > 3 * INTERVALS.agents);
  const cut = data !== null && data.truncated !== false;
  const isCurrent = lastGoodAt !== null && !old;
  const isRead = isCurrent && !cut;
  const worktrees = list(data?.worktrees);
  const unknown = worktrees.some((w) => w.agents.some((a) => !STATES.includes(a.state)));
  const note = isRead ? (unknown ? 'list not complete' : null)
    : isOff ? 'off' : lastGoodAt === null ? 'not read' : old ? 'old' : 'list not complete';
  return { name, isCurrent, isRead, unknown, worktrees, row: { name: `host:${name}`, ok: isRead, lastGoodAt, note } };
}

export function readSources(raw, nowMs) {
  const ps = raw.agents.data ?? {};
  const omitted = list(ps.hostScope?.omittedHostIds);
  const omittedNames = omitted.map((id) => computerName(ps, id));
  const omittedSet = new Set(omittedNames);
  // Each entry is a computer: { name }.
  const unreachable = list(raw.bots.data?.unreachable).map((host) => text(host?.name) ?? 'name not known');
  const unreachableSet = new Set(unreachable);
  // A reply that does not say it is complete is not complete.
  const psCut = raw.agents.data !== null && (ps.truncated !== false || !Array.isArray(ps.hostScope?.omittedHostIds));
  const botsCut = raw.bots.data !== null && !Array.isArray(raw.bots.data.unreachable);

  const localWorktrees = list(ps.worktrees);
  const localUnknown = localWorktrees.some((w) => w.agents.some((a) => !STATES.includes(a.state)));
  const agentsSource = sourceRow('agents', raw.agents, INTERVALS.agents, nowMs, !psCut && !localUnknown);
  const botsSource = sourceRow('bots', raw.bots, INTERVALS.bots, nowMs, !botsCut);
  const botsComplete = botsSource.ok && !botsCut;

  // When a newer, complete local read no longer omits a computer, drop it from stale cached unreachable.
  const dropStaleUnreachable = agentsSource.ok && !psCut
    && raw.bots.lastGoodAt !== null && raw.agents.lastGoodAt > raw.bots.lastGoodAt;
  const activeUnreachable = dropStaleUnreachable ? unreachable.filter((name) => omittedSet.has(name)) : unreachable;

  const rawHosts = raw.hosts ?? {};
  const hostNames = [...new Set([...omittedNames, ...activeUnreachable, ...Object.keys(rawHosts)])];
  const hostEntries = hostNames.map((name) => hostEntry(name, own(rawHosts, name), nowMs, unreachableSet.has(name)));
  const unreadHosts = new Set(hostEntries.filter((h) => !h.isRead).map((h) => h.name));
  // A read computer still listed in cached unreachable has no bots in the cached bot list yet.
  const staleUnreachable = hostEntries.some((h) => h.isRead && unreachableSet.has(h.name));

  const itemEntry = (host, bot, source) => {
    const data = list(source.data);
    const label = host === null ? `items:${bot}` : `items:${host}:${bot}`;
    return { host, bot, id: botId(host, bot), data, row: sourceRow(label, source, INTERVALS.items, nowMs, data.every((i) => ITEM_STATES.includes(i.status))) };
  };
  const localItemSources = Object.entries(raw.items ?? {}).map(([bot, source]) => itemEntry(null, bot, source));
  const remoteItemSources = Object.entries(raw.hostItems ?? {}).flatMap(([host, map]) => (
    Object.entries(map ?? {}).map(([bot, source]) => itemEntry(host, bot, source))
  ));
  const allItemSources = [...localItemSources, ...remoteItemSources];
  const itemByBot = new Map(allItemSources.map((s) => [s.id, s]));
  const items = allItemSources.flatMap((s) => s.data.map((item) => ({ ...item, bot: s.bot, host: s.host, botId: s.id })));

  const botEntries = list(raw.bots.data?.bots).map((b) => {
    const host = (b?.server ?? null) === null ? null : (text(b.server?.name) ?? 'name not known');
    return { name: b.name, host, id: botId(host, b.name) };
  });
  const listedBots = new Set(botEntries.map((b) => b.id).filter(Boolean));
  // A home chat belongs to its own computer's bot. A remote worker falls back to local only with a complete bot list.
  const ownerOf = (host, worktree) => {
    const name = text(worktree.bot);
    if (!name) return null;
    if (host === null || worktree.botHome === true) return botId(host, name);
    const remote = botId(host, name);
    if (listedBots.has(remote)) return remote;
    return botsComplete && !unreachableSet.has(host) ? botId(null, name) : remote;
  };

  const allWorktrees = [
    ...localWorktrees.map((worktree) => ({ host: null, worktree, sourceOk: agentsSource.ok })),
    ...hostEntries.flatMap((h) => h.worktrees.map((worktree) => ({ host: h.name, worktree, sourceOk: h.isCurrent }))),
  ];
  // "Data from HH:MM" uses only this computer's reads.
  const readTimes = [agentsSource, ...localItemSources.map((s) => s.row)].map((s) => s.lastGoodAt).filter((at) => at !== null);

  return {
    agentsSource,
    botsSource,
    psCut,
    botsComplete,
    hostEntries,
    unreadHosts,
    staleUnreachable,
    allItemSources,
    itemByBot,
    items,
    botEntries,
    ownerOf,
    allWorktrees,
    unknownState: localUnknown || hostEntries.some((h) => h.unknown),
    readTimes,
  };
}
