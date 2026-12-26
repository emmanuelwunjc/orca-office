// Pure function: raw data, config and time give the panel model.
import { INTERVALS, parseSelector } from './collect.js';

const MINUTE = 60000;
const DAY = 24 * 60 * MINUTE;
const WAIT_MS = MINUTE;
const RANK = ['red', 'yellow', 'gray', 'green'];
const STATES = ['working', 'waiting', 'blocked', 'done'];
const ITEM_STATES = ['needs_you', 'in_progress'];
const LINE_BREAK = /[\r\n\u2028\u2029]/;
const CARD_TEXT = 160; // characters
const FINISHED = 60 * MINUTE; // the coffee corner
const COFFEE_TITLES = 3;
const NOT_A_REQUEST = /^\s*(<|────)/; // markup, or a relay header

const time = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const text = (v) => (typeof v === 'string' && v.trim() !== '' ? v : null);
const waits = (agent) => agent.state === 'waiting' || agent.state === 'blocked';
const list = (v) => (Array.isArray(v) ? v : []);
// A value that is not a string is never a key: it must not stop the full page.
const own = (map, key) => (map && typeof key === 'string' && Object.hasOwn(map, key) ? map[key] : undefined);
const botId = (host, name) => (text(name) ? JSON.stringify([host ?? null, name]) : null);
const paneId = (host, key) => (text(key) ? JSON.stringify([host ?? null, key]) : null);
const sessionId = (host, id) => (text(id) ? JSON.stringify([host ?? null, id]) : null);
const deskKey = (host, agent) => {
  const id = text(agent.orcaSessionId) ?? text(agent.paneKey);
  return id ? (host === null ? id : `host:${encodeURIComponent(host)}:${id}`) : null;
};

// "--environment Name" gives "Name". An id is never shown.
const computerName = (ps, id) => {
  const selector = list(ps.hostScope?.omittedHostSelectors).find((s) => s?.hostId === id)?.selector;
  return parseSelector(selector) ?? 'name not known';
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

const mapped = (config, name) => (text(name) ? own(config.projects, name) ?? name : null);
const projectOf = (config, worktree) => mapped(config, worktree.botHome === true ? worktree.bot : worktree.repo);

const NOT_SURE = 'Not sure';
const START_WORD = /^\[([^\]]*)\]\s+(\S[\s\S]*)$/; // "[Word] Short title"

// The configured department in the start text, and the title without it. Leads is only for bot home chats.
function startWord(config, title) {
  const [, word, rest] = START_WORD.exec(title?.trim() ?? '') ?? [];
  const department = word && list(config.departments)
    .find((name) => name !== 'Leads' && String(name).toLowerCase() === word.toLowerCase());
  return department ? { department, title: rest } : null;
}

// The department of an agent, and its start text as the page shows it.
function placeOf(config, worktree, agent) {
  const byBot = own(config.bots, worktree.bot);
  const title = text(agent.taskTitle);
  if (worktree.botHome === true) return { department: byBot || 'Leads', title, reason: byBot ? 'bot in the config' : 'bot home chat' };
  const start = startWord(config, title);
  if (start) return { ...start, reason: 'word in the start text' };
  const lower = (title ?? '').toLowerCase();
  const word = Object.keys(config.titleWords ?? {}).find((w) => lower.includes(w.toLowerCase()));
  const byWord = word && config.titleWords[word];
  const reason = byBot ? 'bot in the config' : byWord ? 'word in the title' : 'no match';
  return { department: byBot || byWord || NOT_SURE, title, reason };
}

function sentenceOf(department, title, agent, items, ownerId) {
  if (department === 'Leads') {
    const [newest] = items
      .filter((i) => i.status === 'in_progress' && i.chat?.id === agent.orcaSessionId && (!ownerId || i.botId === ownerId) && text(i.title))
      .sort((a, b) => (time(b.updatedAt) ?? 0) - (time(a.updatedAt) ?? 0));
    if (newest) return newest.title;
  }
  return title ?? text(agent.conversationName);
}

// The last request of a bot chat, only when it reads as a short title.
function requestOf(agent) {
  const request = text(agent.botLatestRequest?.text) ?? text(agent.botLatestRequest?.name);
  return request && request.length <= 80 && !LINE_BREAK.test(request) && !NOT_A_REQUEST.test(request) ? request : null;
}

// The work of a bot home chat. `open` holds the in_progress items of the sources that are not old.
function homeWork(host, ownerId, agent, open, fresh, atWork) {
  const work = (from, sentence, more = 0) => ({ sentence, from, more });
  const newest = (items) => [...items].sort((a, b) => (time(b.updatedAt) ?? 0) - (time(a.updatedAt) ?? 0))[0].title;
  const id = text(agent.orcaSessionId);
  const mine = id && ownerId ? open.filter((i) => i.botId === ownerId && i.chat?.id === id) : [];
  if (mine.length) return work('item', newest(mine), mine.length - 1);
  // A home chat that was replaced leaves its items on the older chat.
  const loose = ownerId ? open.filter((i) => i.botId === ownerId && !atWork.has(sessionId(host, i.chat?.id))) : [];
  if (loose.length) return work('bot-item', newest(loose), loose.length - 1);
  // A finished chat shows only the title of an item: its title and its last request can be a chat message.
  if (agent.state !== 'done') {
    if (text(agent.taskTitle)) return work('title', agent.taskTitle);
    const request = requestOf(agent);
    if (request) return work('request', request);
  }
  return fresh.has(ownerId) ? work('none', 'No open work') : work('unknown', 'Work not known');
}

// A code span, or a pair of ** or __ around words. A name such as a_b, 2*3 or __init__.py has no such pair.
const MARKS = /`([^`]*)`|(?<![\w*])(\*\*|__)(?=\S)(.+?)(?<=\S)\2(?![\w*]|\.\w)/g;
// A line with no Markdown marks: a heading mark at its start, pairs around words, and backticks.
const noMarks = (line) => line.replace(/^#{1,6}\s+/, '')
  .replace(MARKS, (all, code, mark, words) => code ?? words).replace(/`/g, '');

// The first line of a text of an agent, at most 160 characters. It is outside text and can be private.
// `clean` runs before the cut, so the cut never leaves one half of a pair. It reads at most 10 times the cut,
// so a very long line costs little.
function firstLine(value, clean = (line) => line) {
  const [first] = (text(value)?.trim() ?? '').split(LINE_BREAK);
  return text([...clean(first.trim().slice(0, 10 * CARD_TEXT)).trim()].slice(0, CARD_TEXT).join(''));
}

// The bot of a worker, and whether its parent is the home chat of that bot.
function jobFrom(host, worktree, agent, ownerId, homePanes) {
  const bot = worktree.botHome === true ? null : text(worktree.bot);
  if (!bot) return null;
  const parent = paneId(host, agent.parentPaneKey);
  return parent && homePanes.get(parent) === ownerId ? `${bot}, from its home chat` : bot;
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
    .sort((a, b) => (a === NOT_SURE) - (b === NOT_SURE));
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

// One entry for each session.
const unique = (entries) => [...new Map(entries.map((e) => [e.desk.key ?? e, e])).values()];
const newestFirst = (a, b) => (time(b.agent.stateStartedAt) ?? 0) - (time(a.agent.stateStartedAt) ?? 0);

// The finished workers of the last hour. A closed terminal can leave the read, so the count can be low.
function coffeeOf(workers, now) {
  const done = unique(workers.filter((e) => e.agent.state === 'done' && time(e.agent.stateStartedAt) !== null
    && e.agent.stateStartedAt <= now && now - e.agent.stateStartedAt <= FINISHED)).sort(newestFirst);
  const titles = done.map((e) => e.desk.sentence).filter(Boolean).slice(0, COFFEE_TITLES);
  return { count: done.length, titles, more: done.length - titles.length };
}

function projectRow(config, entry, content, now) {
  let file = null;
  try {
    file = JSON.parse(content);
  } catch {
    // No usable file: the row says "not known".
  }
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
  const unreachableSet = new Set(unreachable);
  // A reply that does not say it is complete is not complete.
  const psCut = raw.agents.data !== null && (ps.truncated !== false || !Array.isArray(ps.hostScope?.omittedHostIds));
  const botsCut = raw.bots.data !== null && !Array.isArray(raw.bots.data.unreachable);

  const rawHosts = raw.hosts ?? {};
  const hostNames = [...new Set([...omitted.map((id) => computerName(ps, id)), ...unreachable, ...Object.keys(rawHosts)])];
  const hostEntries = hostNames.map((name) => hostEntry(name, own(rawHosts, name), nowMs, unreachableSet.has(name)));
  const unreadHosts = new Set(hostEntries.filter((h) => !h.isRead).map((h) => h.name));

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

  const localWorktrees = list(ps.worktrees);
  const localUnknown = localWorktrees.some((w) => w.agents.some((a) => !STATES.includes(a.state)));
  const unknownState = localUnknown || hostEntries.some((h) => h.unknown);
  const agentsSource = sourceRow('agents', raw.agents, INTERVALS.agents, nowMs, !psCut && !localUnknown);
  const botsSource = sourceRow('bots', raw.bots, INTERVALS.bots, nowMs, !botsCut);
  const botsComplete = botsSource.ok && !botsCut;

  const botEntries = list(raw.bots.data?.bots).map((b) => {
    const host = (b?.server ?? null) === null ? null : (text(b.server?.name) ?? 'name not known');
    return { name: b.name, host, id: botId(host, b.name) };
  });
  const listedBots = new Set(botEntries.map((b) => b.id).filter(Boolean));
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

  // Old item data is never shown as the work of a bot home chat.
  const fresh = new Set(allItemSources.filter((s) => s.row.ok).map((s) => s.id));
  const open = items.filter((i) => fresh.has(i.botId) && i.status === 'in_progress' && text(i.title));
  const atWork = new Set(allWorktrees.flatMap(({ host, worktree }) => (
    worktree.agents.filter((a) => a.state !== 'done').map((a) => sessionId(host, a.orcaSessionId))
  )).filter(Boolean));

  const homePanes = new Map(allWorktrees.filter(({ worktree }) => worktree.botHome === true).flatMap(({ host, worktree }) => {
    const owner = ownerOf(host, worktree);
    return worktree.agents.filter((a) => text(a.paneKey)).map((a) => [paneId(host, a.paneKey), owner]);
  }));

  const entries = allWorktrees.flatMap(({ host, worktree, sourceOk }) => {
    const ownerId = ownerOf(host, worktree);
    return worktree.agents.map((agent) => {
      const { department, title, reason } = placeOf(config, worktree, agent);
      let status = statusOf(agent, quietMs, nowMs);
      if (!sourceOk && status !== 'red') status = 'gray';
      const work = worktree.botHome === true
        ? homeWork(host, ownerId, agent, open, fresh, atWork)
        : { sentence: sentenceOf(department, title, agent, items, ownerId), from: null, more: 0 };
      const desk = {
        key: deskKey(host, agent),
        project: projectOf(config, worktree),
        sentence: work.sentence,
        status,
        minutes: minutesSince(agent.stateStartedAt, nowMs),
        quietMinutes: minutesSince(agent.updatedAt, nowMs),
        from: work.from,
        more: work.more,
        reason,
        jobFrom: jobFrom(host, worktree, agent, ownerId, homePanes),
        tool: firstLine(agent.toolName),
        words: firstLine(agent.lastAssistantMessage, noMarks),
        agents: null, // only on the desk of a lead
        openItems: null,
        host,
      };
      return { agent, department, desk, bot: worktree.bot, host, ownerId, home: worktree.botHome === true };
    });
  });

  const needsYou = items.filter((i) => i.status === 'needs_you' && !snoozed(i, nowMs));
  const matchesItem = (e, item) => text(e.agent.orcaSessionId) !== null && e.agent.orcaSessionId === item.chat?.id
    && (item.host === null ? (e.host === null || e.ownerId === item.botId) : e.host === item.host);
  const waiting = [
    ...needsYou.map((item) => ({
      key: item.host === null ? `item:${text(item.uid) ?? 'name not known'}` : `item:${encodeURIComponent(item.host)}:${text(item.uid) ?? 'name not known'}`,
      project: entries.find((e) => matchesItem(e, item))?.desk.project ?? mapped(config, item.bot),
      text: text(item.title) ?? text(item.question?.text),
      since: time(item.updatedAt),
      from: 'item',
      by: item.bot,
    })),
    ...entries.filter((e) => waits(e.agent) && !needsYou.some((i) => matchesItem(e, i)))
      .map((e) => agentRow(e, nowMs)).filter(Boolean),
  ].sort((a, b) => (a.since ?? 0) - (b.since ?? 0));

  const projects = (config.progress ?? []).map((entry) => projectRow(config, entry, raw.progress[entry], nowMs));
  const progressRows = projects.map((p) => ({
    name: `progress:${p.name}`, ok: p.known, lastGoodAt: p.known ? nowMs : null, note: p.known ? null : 'not read',
  }));

  // "Data from HH:MM" uses only this computer's reads.
  const readTimes = [agentsSource, ...localItemSources.map((s) => s.row)].map((s) => s.lastGoodAt).filter((at) => at !== null);
  const thisComplete = !error && agentsSource.ok && !psCut;
  const departmentsComplete = thisComplete && unreadHosts.size === 0;
  const counted = thisComplete && botsComplete;
  const partial = counted && unreadHosts.size > 0;
  const here = (b) => !partial || b.host === null;
  const openItems = (id) => {
    const info = id && itemByBot.get(id);
    return info?.row.ok && info.row.note === null ? info.data.length : null;
  };
  const homes = entries.filter((e) => e.home);
  const workers = entries.filter((e) => !e.home);
  const crew = (id) => unique(workers.filter((e) => e.ownerId === id && (!partial || e.host === null) && e.agent.state !== 'done')).length;
  for (const e of homes.filter((h) => h.department === 'Leads')) {
    e.desk.agents = counted && e.ownerId && (!partial || e.host === null) ? crew(e.ownerId) : null;
    e.desk.openItems = openItems(e.ownerId);
  }

  // A lead with nothing to do. Each doubt keeps its desk.
  const done = (e) => e.agent.state === 'done';
  const quietMap = new Map();
  if (counted) {
    for (const b of botEntries.filter(here)) {
      if (!b.id || quietMap.has(b.id) || (own(config.bots, b.name) ?? 'Leads') !== 'Leads') continue;
      if (openItems(b.id) === null || items.some((i) => i.status === 'needs_you' && i.botId === b.id)) continue;
      if (entries.every((e) => e.ownerId !== b.id || done(e))) quietMap.set(b.id, b);
    }
  }

  // A done home chat has one desk for its bot: the newest, when no home chat of the bot is at work.
  const atHome = new Set(homes.filter((e) => !done(e)).map((e) => e.ownerId));
  const homeDesks = new Map();
  for (const e of [...homes].filter((h) => done(h) && !atHome.has(h.ownerId) && !quietMap.has(h.ownerId)).sort(newestFirst)) {
    const key = e.ownerId ?? e.desk.key;
    if (!homeDesks.has(key)) homeDesks.set(key, { ...e.desk, status: 'done', department: e.department });
  }
  const coffee = counted ? coffeeOf(partial ? workers.filter((e) => e.host === null) : workers, nowMs) : null;
  const itemRows = allItemSources.map((s) => s.row);

  return {
    error,
    readAt: readTimes.length ? Math.min(...readTimes) : null,
    waitingComplete: departmentsComplete && !unknownState && botsComplete && itemRows.every((s) => s.ok && s.note === null),
    departmentsComplete,
    ticketPrefixes: config.ticketPrefixes ?? [], // title codes that the web page moves to the small line
    waiting,
    projects,
    departments: departmentsOf(config, entries),
    // Only the web page reads the next four. The panel does not change.
    homeDesks: [...homeDesks.values()],
    corner: counted ? [...quietMap.values()].map((b) => {
      const chats = homes.filter((e) => e.ownerId === b.id);
      return { name: mapped(config, b.name), host: b.host, chat: chats.length > 0, desks: chats.map((e) => e.desk.key).filter(Boolean) };
    }) : null,
    coffee,
    partial,
    // Every configured department, also with no agent.
    rooms: [...new Set(config.departments ?? [])].filter((name) => name !== NOT_SURE),
    sources: [agentsSource, botsSource, ...itemRows, ...hostEntries.map((h) => h.row), ...progressRows],
  };
}
