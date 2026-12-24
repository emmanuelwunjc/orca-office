// Pure function: raw data, config and time give the panel model.
import { INTERVALS } from './collect.js';

const MINUTE = 60000;
const DAY = 24 * 60 * MINUTE;
const WAIT_MS = MINUTE;
const RANK = ['red', 'yellow', 'gray', 'green'];
const STATES = ['working', 'waiting', 'blocked', 'done'];
const ITEM_STATES = ['needs_you', 'in_progress'];
const LINE_BREAK = /[\r\n\u2028\u2029]/;
const NOT_A_REQUEST = /^\s*(<|────)/; // markup, or a relay header

const time = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const text = (v) => (typeof v === 'string' && v.trim() !== '' ? v : null);
const waits = (agent) => agent.state === 'waiting' || agent.state === 'blocked';
const list = (v) => (Array.isArray(v) ? v : []);
// A value that is not a string is never a key: it must not stop the full page.
const own = (map, key) => (map && typeof key === 'string' && Object.hasOwn(map, key) ? map[key] : undefined);

// "--environment Name" gives "Name". An id is never shown.
const computerName = (ps, id) => {
  const selector = list(ps.hostScope?.omittedHostSelectors).find((s) => s?.hostId === id)?.selector;
  return text(text(selector)?.replace(/^--environment\s+/, '').replace(/^(['"])(.*)\1$/, '$2')) ?? 'name not known';
};

// Minutes from `then` to `now`, or null when not known.
const minutesSince = (then, now) => (time(then) === null || then > now ? null : Math.floor((now - then) / MINUTE));

function sourceRow(name, source, interval, now, complete) {
  const { lastGoodAt, failed } = source;
  const age = now - lastGoodAt;
  const old = lastGoodAt !== null && (failed || age < 0 || age > 3 * interval);
  const note = lastGoodAt === null ? 'not read' : old ? 'old' : complete ? null : 'list not complete';
  return { name, ok: lastGoodAt !== null && !old, lastGoodAt, note };
}

const mapped = (config, name) => (text(name) ? own(config.projects, name) ?? name : null);
const projectOf = (config, worktree) => mapped(config, worktree.botHome === true ? worktree.bot : worktree.repo);

function departmentOf(config, worktree, agent) {
  const byBot = own(config.bots, worktree.bot);
  if (byBot) return byBot;
  if (worktree.botHome === true) return 'Leads';
  if (!agent.parentPaneKey) return 'Other';
  const title = (text(agent.taskTitle) ?? '').toLowerCase();
  const word = Object.keys(config.titleWords ?? {}).find((w) => title.includes(w.toLowerCase()));
  if (word) return config.titleWords[word];
  return worktree.bot ? 'Build' : 'Other';
}

function sentenceOf(department, agent, items) {
  if (department === 'Leads') {
    const [newest] = items
      .filter((i) => i.status === 'in_progress' && i.chat?.id === agent.orcaSessionId && text(i.title))
      .sort((a, b) => (time(b.updatedAt) ?? 0) - (time(a.updatedAt) ?? 0));
    if (newest) return newest.title;
  }
  return text(agent.taskTitle) ?? text(agent.conversationName);
}

// The last request of a bot chat, only when it reads as a short title.
function requestOf(agent) {
  const request = text(agent.botLatestRequest?.text) ?? text(agent.botLatestRequest?.name);
  return request && request.length <= 80 && !LINE_BREAK.test(request) && !NOT_A_REQUEST.test(request) ? request : null;
}

// The work of a bot home chat. `open` holds the in_progress items of the sources that are not old.
function homeWork(bot, agent, open, fresh, atWork) {
  const work = (from, sentence, more = 0) => ({ sentence, from, more });
  const newest = (items) => [...items].sort((a, b) => (time(b.updatedAt) ?? 0) - (time(a.updatedAt) ?? 0))[0].title;
  const id = text(agent.orcaSessionId);
  const mine = id ? open.filter((i) => i.chat?.id === id) : [];
  if (mine.length) return work('item', newest(mine), mine.length - 1);
  // A home chat that was replaced leaves its items on the older chat.
  const loose = open.filter((i) => i.bot === bot && !atWork.has(i.chat?.id));
  if (loose.length) return work('bot-item', newest(loose), loose.length - 1);
  if (text(agent.taskTitle)) return work('title', agent.taskTitle);
  const request = requestOf(agent);
  if (request) return work('request', request);
  return fresh.has(bot) ? work('none', 'No open work') : work('unknown', 'Work not known');
}

function statusOf(agent, quietMs, now) {
  if (waits(agent)) return 'red';
  if (agent.state !== 'working' || time(agent.updatedAt) === null) return 'gray';
  return now - agent.updatedAt > quietMs ? 'yellow' : 'green';
}

function snoozed(item, now) {
  const until = typeof item.snoozedUntil === 'string' ? Date.parse(item.snoozedUntil) : item.snoozedUntil;
  return time(until) !== null && until > now;
}

function agentRow(entry, now) {
  const { agent, desk } = entry;
  const since = time(agent.stateStartedAt) !== null && agent.stateStartedAt <= now ? agent.stateStartedAt : null;
  if (since !== null && now - since <= WAIT_MS) return null; // no valid start time: show at once
  return { key: `agent:${desk.key}`, project: desk.project, text: desk.sentence, since, from: 'agent', by: null };
}

function departmentsOf(config, entries) {
  const names = [...new Set([...(config.departments ?? []), ...entries.map((e) => e.department)])]
    .sort((a, b) => (a === 'Other') - (b === 'Other'));
  return names.map((name) => {
    const mine = entries.filter((e) => e.department === name && e.agent.state !== 'done');
    const desks = mine.map((e) => e.desk);
    return {
      name,
      working: mine.filter((e) => e.agent.state === 'working').length,
      status: RANK.find((status) => desks.some((d) => d.status === status)),
      desks,
    };
  }).filter((d) => d.desks.length > 0);
}

function projectRow(config, entry, content, now) {
  let file = null;
  try {
    file = JSON.parse(content);
  } catch {
    // No usable file: the row says "not known".
  }
  // The file names the project. Else the config does.
  const name = text(file?.project) ?? mapped(config, entry) ?? entry;
  const unknown = { name, known: false, state: null, done: null, total: null, unit: null, goal: null, updatedAt: null, old: null };
  const updatedAt = Date.parse(file?.updatedAt);
  if (!Number.isFinite(updatedAt)) return unknown;
  const row = { ...unknown, known: true, goal: text(file.goal), updatedAt, old: now - updatedAt > DAY };
  if (file.state !== undefined) {
    const oneLine = text(file.state) && file.state.length <= 60 && !LINE_BREAK.test(file.state);
    return oneLine ? { ...row, state: file.state } : unknown;
  }
  const { done, total } = file;
  const counts = Number.isInteger(done) && Number.isInteger(total) && done >= 0 && total > 0 && done <= total;
  return counts ? { ...row, done, total, unit: text(file.unit) } : unknown;
}

export function buildModel(raw, rawConfig, nowMs) {
  const error = rawConfig?.error ?? null;
  const config = error ? {} : rawConfig;
  const quietMs = (config.quiet_minutes ?? 20) * MINUTE;

  const ps = raw.agents.data ?? {};
  const omitted = list(ps.hostScope?.omittedHostIds);
  // Each entry is a computer: { name }.
  const unreachable = list(raw.bots.data?.unreachable).map((host) => text(host?.name) ?? 'name not known');
  // A reply that does not say it is complete is not complete.
  const psCut = raw.agents.data !== null && (ps.truncated !== false || !Array.isArray(ps.hostScope?.omittedHostIds));
  const botsCut = raw.bots.data !== null && !Array.isArray(raw.bots.data.unreachable);

  const itemSources = Object.entries(raw.items);
  const items = itemSources.flatMap(([bot, source]) => list(source.data).map((item) => ({ ...item, bot })));

  const worktrees = list(ps.worktrees);
  const unknownState = worktrees.some((w) => w.agents.some((a) => !STATES.includes(a.state)));
  const agentsSource = sourceRow('agents', raw.agents, INTERVALS.agents, nowMs, !psCut && !unknownState);
  const botsSource = sourceRow('bots', raw.bots, INTERVALS.bots, nowMs, !botsCut);
  const itemRows = itemSources.map(([bot, source]) => sourceRow(`items:${bot}`, source, INTERVALS.items, nowMs,
    list(source.data).every((i) => ITEM_STATES.includes(i.status))));

  // Old item data is never shown as the work of a bot home chat.
  const fresh = new Set(itemSources.filter((_, at) => itemRows[at].ok).map(([bot]) => bot));
  const open = items.filter((i) => fresh.has(i.bot) && i.status === 'in_progress' && text(i.title));
  const atWork = new Set(worktrees.flatMap((w) => w.agents).filter((a) => a.state !== 'done').map((a) => a.orcaSessionId).filter(Boolean));

  const entries = worktrees.flatMap((worktree) => worktree.agents.map((agent) => {
    const department = departmentOf(config, worktree, agent);
    let status = statusOf(agent, quietMs, nowMs);
    if (!agentsSource.ok && status !== 'red') status = 'gray';
    const work = worktree.botHome === true
      ? homeWork(worktree.bot, agent, open, fresh, atWork)
      : { sentence: sentenceOf(department, agent, items), from: null, more: 0 };
    const desk = {
      key: text(agent.orcaSessionId) ?? text(agent.paneKey),
      project: projectOf(config, worktree),
      sentence: work.sentence,
      status,
      minutes: minutesSince(agent.stateStartedAt, nowMs),
      quietMinutes: minutesSince(agent.updatedAt, nowMs),
      from: work.from,
      more: work.more,
    };
    return { agent, department, desk };
  }));

  const needsYou = items.filter((i) => i.status === 'needs_you' && !snoozed(i, nowMs));
  const asked = new Set(needsYou.map((i) => i.chat?.id).filter(Boolean));
  const waiting = [
    ...needsYou.map((item) => ({
      key: `item:${text(item.uid) ?? 'name not known'}`,
      project: entries.find((e) => e.agent.orcaSessionId && e.agent.orcaSessionId === item.chat?.id)?.desk.project
        ?? mapped(config, item.bot),
      text: text(item.title) ?? text(item.question?.text),
      since: time(item.updatedAt),
      from: 'item',
      by: item.bot,
    })),
    ...entries.filter((e) => waits(e.agent) && !asked.has(e.agent.orcaSessionId))
      .map((e) => agentRow(e, nowMs)).filter(Boolean),
  ].sort((a, b) => (a.since ?? 0) - (b.since ?? 0));

  // One row for each computer. "off": it did not answer. "not read": the reply left it out.
  const hosts = [...new Set([...omitted.map((id) => computerName(ps, id)), ...unreachable])]
    .map((name) => ({ name: `host:${name}`, ok: false, lastGoodAt: null, note: unreachable.includes(name) ? 'off' : 'not read' }));
  const projects = (config.progress ?? []).map((entry) => projectRow(config, entry, raw.progress[entry], nowMs));
  const progressRows = projects.map((p) => ({
    name: `progress:${p.name}`, ok: p.known, lastGoodAt: p.known ? nowMs : null, note: p.known ? null : 'not read',
  }));

  const reads = [agentsSource, ...itemRows];
  const readTimes = reads.map((s) => s.lastGoodAt).filter((at) => at !== null);
  const departmentsComplete = !error && agentsSource.ok && !psCut && hosts.length === 0;

  return {
    error,
    readAt: readTimes.length ? Math.min(...readTimes) : null,
    waitingComplete: departmentsComplete && !unknownState && botsSource.ok && !botsCut
      && itemRows.every((s) => s.ok && s.note === null),
    departmentsComplete,
    ticketPrefixes: config.ticketPrefixes ?? [], // title codes that the web page moves to the small line
    waiting,
    projects,
    departments: departmentsOf(config, entries),
    sources: [agentsSource, botsSource, ...itemRows, ...hosts, ...progressRows],
  };
}
