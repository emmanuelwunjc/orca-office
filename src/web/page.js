// The office page. Pure: a model gives escaped HTML. The shell stays; the fragment holds the data parts.
import { readFileSync } from 'node:fs';
import { INTERVALS } from '../collect.js';
import { dog, dogCss } from './dog.mjs';
import { scene } from './scene.mjs';
import { coffeeCorner, furniture, job, plant, quietCorner, windowPane, HUES, LEADS, NOT_SURE } from './rooms.mjs';
import { DICT } from './i18n-dict.mjs';
import {
  agentCount, agentsNowRow, cardLabel, coffeeMore, configError, crewCount, deptName,
  headSummary, homeFallback, inWorkText, jobFromHtml, lastReportText, moreInProgress,
  normalizeLang, onHostHtml, progressAria, progressCount, reasonText, sourceProblem,
  splitJobFrom, stateLabel, textOf, uniqueLabel, waitHeading, waitMeta, whereSuffix,
} from './i18n.mjs';

const SYMBOLS = { red: '\u25a0', yellow: '\u25b2', gray: '\u25cb', green: '\u25cf', done: '\u2713' };
const ORDER = Object.keys(SYMBOLS); // waiting first, then quiet, not known, at work, done
const FULL = 40; // a title up to this length always shows in full
const ROOMY = 20; // with this many agents or fewer, each open room has a larger piece of furniture

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ENTITIES[c]);
const bdi = (v) => `<bdi>${esc(v)}</bdi>`; // text from outside
const clock = (ms) => new Date(ms).toTimeString().slice(0, 5); // local HH:MM
const project = (name, lang) => (name == null ? esc(textOf(lang).projectNotKnown) : bdi(name));
const mark = (status, lang, extra = '') => `<span class="mark${extra}"><span aria-hidden="true">${SYMBOLS[status]}</span> ${stateLabel(status, lang)}</span>`;
// The second mark shows only when the page is old (style.css). A finished chat stays finished.
const marks = (status, lang) => mark(status, lang) + (status === 'done' ? '' : mark('gray', lang, ' was'));

// A ticket code at the start of a title moves to the small line.
export function splitTitle(title, prefixes = []) {
  const letters = prefixes.map((p) => `|${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\d+`).join('');
  const code = `(?:(?:[Pp][Rr]|[Ii][Ss][Ss][Uu][Ee]|[Tt][Ii][Cc][Kk][Ee][Tt]) ?\\d+|#\\d+${letters})(?:-?[a-z])?`;
  const found = new RegExp(`^\\s*(${code})(?: (round \\d+))?(?::|,| -)\\s+(\\S.*)$`).exec(title);
  if (!found) return { task: title, tags: [] };
  const [, tag, round, rest] = found;
  return { task: rest[0].toUpperCase() + rest.slice(1), tags: round ? [tag, round] : [tag] };
}

const small = (parts) => parts.join(', ');
const sr = (html) => `<span class="sr">, ${html}</span>`;

// Top to bottom: state mark and word, the dog, the title. A Leads desk also has its name.
// The hidden parts give the accessible name: state, department, title, project.
function cell(desk, lang) {
  const lead = desk.department === LEADS;
  const about = [project(desk.project, lang), ...desk.tags.map(bdi)];
  const title = [...desk.task].length > FULL ? 'task long' : 'task';
  const taskHtml = desk.staticTask ? esc(desk.task) : bdi(desk.task);
  return `<li class="cell" data-key="cell:${esc(desk.key)}"><button type="button" class="desk ${desk.status}" data-key="${esc(desk.key)}" aria-pressed="false">`
    + `${marks(desk.status, lang)}${sr(bdi(deptName(desk.department, lang)))}${scene(desk.status)}<span class="sr">, </span><span class="${title}">${taskHtml}</span>`
    + (lead ? `<span class="name"><span class="sr">, </span>${small(about)}${desk.agents === null ? '' : `<span class="crew">${crewCount(desk.agents, desk.partial, lang)}</span>`}</span>` : sr(small(about)))
    + '</button></li>';
}

// An empty room says "Closed", or "Not known" when the read is not complete. The Leads room is never closed.
function room({ name, hue, desks, complete, roomy, corner = '', lang }) {
  const t = textOf(lang);
  const label = deptName(name, lang);
  const lead = name === LEADS;
  const closed = !lead && desks.length === 0;
  const unknown = !complete && desks.length === 0;
  // A closed room carries both words. style.css shows "Not known" when the page is old.
  const word = unknown ? t.notKnown : closed ? `<span class="now">${t.closed}</span><span class="was">${t.notKnown}</span>` : null;
  const cls = `room${lead ? ' lead' : ''}${closed ? ' empty' : ''}`;
  return `<section class="${cls}" data-key="room:${esc(name)}:${hue}" data-hue="${hue}" aria-label="${esc(label)}">`
    + `<header class="sign" data-key="sign"><h3>${bdi(label)}</h3><p>${word ?? job(name, lang)}</p>${closed ? '' : plant}</header>`
    + (closed ? `<div class="faded" data-key="faded">${furniture(name)}</div>`
      : `<ul class="desks" data-key="desks">${desks.map((d) => cell(d, lang)).join('')}</ul>`)
    + (lead ? `${corner}<div class="table" data-key="table">${furniture(name)}</div>` : '')
    + (roomy && !lead && !closed ? `<div class="piece" data-key="piece">${furniture(name)}</div>` : '')
    + '</section>';
}

// A lead with nothing to do: a sleeping dog and its name. With no home chat its state is not known.
// Each mark names the computer of the bot when more than one computer is known.
const quietKey = (name, host) => (host === null ? `quiet:${name}` : `quiet-host:${host.length}:${host}:${name}`);
const quietBot = (showLocalWhere, lang) => ({ name, host = null, chat, desks }) => `<li data-key="${esc(quietKey(name, host))}" data-desks="${esc(desks.join(' '))}" tabindex="-1">${dog('yellow')}<span>${bdi(name)}</span>`
  + `${host !== null ? ` <span>${onHostHtml(host, bdi, lang)}</span>` : showLocalWhere ? ` <span>${textOf(lang).onThisComputer}</span>` : ''}${chat ? '' : ` ${mark('gray', lang)}`}</li>`;

const coffee = ({ count, titles, more }, place, lang) => coffeeCorner(count, [
  ...titles.map(bdi),
  ...(more ? [coffeeMore(more, lang)] : []),
], place, lang);

// The Leads room, then the open rooms in lines, then the empty rooms in a side column.
function office(model, desks, lang) {
  const complete = model.departmentsComplete;
  const listed = [...new Set([...model.rooms, ...model.departments.map((d) => d.name), ...model.homeDesks.map((d) => d.department)])].filter((name) => name !== NOT_SURE);
  const names = [...new Set([LEADS, ...listed, ...(desks.some((d) => d.department === NOT_SURE) ? [NOT_SURE] : [])])];
  const showLocalWhere = model.partial || model.corner?.some((c) => c.host !== null) || model.sources.some((s) => s.name.startsWith('host:'));
  const draw = (name) => room({
    name,
    hue: listed.includes(name) ? listed.indexOf(name) % HUES : name === LEADS ? 0 : 'none',
    desks: desks.filter((d) => d.department === name),
    complete,
    roomy: desks.length <= ROOMY,
    corner: name === LEADS && model.corner?.length ? quietCorner(model.corner.map(quietBot(showLocalWhere, lang)), lang) : '',
    lang,
  }) + (name === LEADS && model.coffee?.count ? coffee(model.coffee, whereSuffix(model.partial, lang), lang) : '');
  const occupied = (name) => name === LEADS || desks.some((d) => d.department === name);
  const shut = names.filter((name) => !occupied(name));
  return `<div class="open" data-key="open">${names.filter(occupied).map(draw).join('')}</div>`
    + (shut.length ? `<div class="shut" data-key="shut">${shut.map(draw).join('')}</div>` : '');
}

// Desks per state, and each thing that waits. Not shown when the read is not complete.
function tally(desks, waits, lang) {
  const counts = ORDER.filter((status) => status !== 'done').map((status) => {
    const count = status === 'red' ? waits : desks.filter((d) => d.status === status).length;
    const cls = count ? status : 'none';
    return `<span class="mark ${cls}"><span aria-hidden="true">${SYMBOLS[status]}</span> ${count} ${stateLabel(status, lang)}</span>`;
  });
  return `<p class="tally" data-key="tally">${counts.join(' ')}</p>`;
}

// The card of a desk. Each part has its own key, so an update changes only the part that is new.
function detail(desk, used, lang) {
  const t = textOf(lang);
  const fact = (key, text) => (text ? `<p class="meta" data-key="${key}">${text}</p>` : '');
  const done = desk.status === 'done';
  const lead = desk.department === LEADS;
  const known = (value) => value !== null;
  const jobInfo = desk.jobFrom ? splitJobFrom(desk.jobFrom) : null;
  const taskHtml = desk.staticTask ? esc(desk.task) : bdi(desk.sentence);
  const name = uniqueLabel(cardLabel(desk.task, desk.project, lang), used, lang);
  return `<div class="card detail ${desk.status}" popover="manual" role="dialog" aria-label="${esc(name)}" data-key="${esc(desk.key)}">`
    + `<header data-key="head"><h2>${project(desk.project, lang)} ${marks(desk.status, lang)}</h2></header>`
    + `<button type="button" class="close" data-key="close">${t.close}</button>`
    + `<p data-key="task">${taskHtml}</p>`
    + fact('department', `${bdi(deptName(desk.department, lang))}${t.comma}${esc(reasonText(desk.reason, lang))}`)
    + fact('job', jobInfo && jobFromHtml(bdi(jobInfo.bot), jobInfo.fromHome, lang))
    + fact('agents', known(desk.agents) && agentsNowRow(desk.agents, desk.partial, lang))
    + fact('items', known(desk.openItems) && `${t.openItems}${desk.openItems}`)
    + fact('work', inWorkText(done, desk.minutes, lang))
    + fact('from', desk.from === 'request' && t.lastRequest)
    + fact('more', !lead && desk.more > 0 && moreInProgress(desk.more, lang))
    + fact('tool', desk.tool && `${t.lastStep}${bdi(desk.tool)}`)
    + fact('report', known(desk.quietMinutes) && lastReportText(desk.quietMinutes, lang))
    + fact('words', desk.words && `${t.lastWords}${bdi(desk.words)}`)
    + '</div>';
}

function waitRow(row, readAt, prefixes, lang, fromByKey) {
  const deskFrom = row.from === 'agent' && row.key.startsWith('agent:') ? fromByKey.get(row.key.slice(6)) : null;
  const stock = homeFallback(deskFrom, lang);
  let body;
  if (stock !== null) {
    body = esc(stock);
  } else if (row.text === null || row.text === undefined) {
    body = esc(textOf(lang).noTitle);
  } else {
    const { task, tags } = splitTitle(row.text, prefixes);
    body = small([bdi(task), ...tags.map(bdi)]);
  }
  const mins = row.since === null || readAt === null || row.since > readAt ? null : Math.floor((readAt - row.since) / 60000);
  return `<li class="wait" data-key="${esc(row.key)}"><p><b><span aria-hidden="true">\u25a0</span> ${project(row.project, lang)}</b> <span class="meta">${waitMeta(row.from === 'item', mins, lang)}</span></p>`
    + `<p>${body}</p></li>`;
}

function bar(row, at, lang) {
  const t = textOf(lang);
  const counted = row.known && row.state === null;
  const value = !row.known ? t.notKnown : counted ? progressCount(row.done, row.total, row.unit ? bdi(row.unit) : '', lang) : bdi(row.state);
  return `<li class="bar" data-key="project:${at}"><p><b>${bdi(row.name)}</b><span>${value}${row.old ? t.oldTag : ''}</span></p>`
    + (counted ? `<progress value="${row.done}" max="${row.total}" aria-label="${esc(progressAria(row.name, row.done, row.total, lang))}"></progress>` : '')
    + '</li>';
}

function taskOf(desk, prefixes, lang) {
  const stock = homeFallback(desk.from, lang, desk.status === 'done');
  if (stock !== null) return { task: stock, tags: [], staticTask: true };
  if (desk.sentence === null || desk.sentence === undefined) return { task: textOf(lang).noTitle, tags: [], staticTask: true };
  return { ...splitTitle(desk.sentence, prefixes), staticTask: false };
}

function desksOf(model, lang) {
  const seen = new Set();
  return [...model.departments.flatMap((d) => d.desks.map((desk) => ({ ...desk, department: d.name }))), ...model.homeDesks]
    .sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status))
    .map((desk, at) => ({
      ...desk,
      ...taskOf(desk, model.ticketPrefixes, lang),
      key: desk.key ?? `desk:${at}`,
      partial: model.partial,
    }))
    .filter((desk) => !seen.has(desk.key) && seen.add(desk.key)); // one session, one desk
}

export function fragment(model, rawLang = 'en') {
  const lang = normalizeLang(rawLang);
  const t = textOf(lang);
  const { error, readAt, waiting, projects, sources, departmentsComplete } = model;
  const agentsAt = sources.find((s) => s.name === 'agents')?.lastGoodAt ?? null;
  const known = agentsAt !== null; // with no agent data there is no room, and never a count of zero
  const desks = known ? desksOf(model, lang) : [];
  const fromByKey = new Map();
  for (const d of [...model.departments.flatMap((dept) => dept.desks), ...model.homeDesks]) {
    if (d.key !== null && d.key !== undefined) fromByKey.set(d.key, d.from);
  }
  const active = desks.filter((d) => d.status !== 'done' && (!model.partial || d.host === null)).length;
  const count = !known ? t.noDataYet : departmentsComplete || model.partial ? agentCount(active, model.partial, lang) : '';
  const problemList = sources.filter((s) => s.note !== null).map((s) => sourceProblem(s, clock, bdi, lang));
  const head = headSummary(problemList, readAt, clock, lang);
  const cardNames = new Set();
  return [
    `<div data-from="head" data-at="${agentsAt ?? ''}">`,
    error === null ? '' : `<p class="error" data-key="error">${esc(configError(error, lang))}</p>`,
    count ? `<p class="meta" data-key="agents">${count}</p>` : '',
    known && departmentsComplete ? tally(desks, waiting.length + model.waitingSoon, lang) : '',
    `<p class="meta" data-key="head">${head}</p></div>`,
    `<h2 data-from="count"><span data-key="count">${waitHeading(waiting.length, model.waitingComplete, lang)}</span></h2>`,
    `<ul data-from="waits">${waiting.map((row) => waitRow(row, readAt, model.ticketPrefixes, lang, fromByKey)).join('')}</ul>`,
    `<ul data-from="projects">${projects.map((row, at) => bar(row, at, lang)).join('')}</ul>`,
    `<div data-from="window">${known && readAt !== null ? `<div data-key="pane">${windowPane(readAt, lang)}</div>` : ''}</div>`,
    `<div data-from="details">${desks.toSorted((a, b) => (a.key < b.key ? -1 : 1)).map((d) => detail(d, cardNames, lang)).join('')}</div>`,
    `<div data-from="rooms">${known ? office(model, desks, lang) : ''}</div>`,
  ].join('');
}

const SHELL = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Office</title><link rel="stylesheet" href="/app.css"><script type="module" src="/app.js"></script></head><body>
<main id="app" data-every="${INTERVALS.agents + 1000}">
<header><h1>Office</h1><div data-part="head"></div><button type="button" id="lang-toggle" class="lang-toggle" lang="${DICT.en.toggleLang}">${DICT.en.toggleText}</button></header>
<p id="line" role="status">Reading.</p>
<section class="waits"><h2 data-part="count"></h2><ul data-part="waits"></ul></section>
<div class="floor"><h2 class="sr">Rooms</h2><div class="topwall"><ul data-part="projects" aria-label="Projects"></ul><div data-part="window"></div></div><div class="rooms" data-part="rooms"></div></div>
<div id="cards" data-part="details"></div>
<svg id="tie" aria-hidden="true" focusable="false"><path/></svg>
</main></body></html>`;

const file = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');

export const page = Object.freeze({
  shell: SHELL,
  css: `${file('./style.css')}${dogCss}\n`,
  js: file('./client.js'),
  tie: file('./tie.mjs'),
  poller: file('./poller.mjs'),
  i18n: file('./i18n.mjs'),
  i18nDict: file('./i18n-dict.mjs'),
  fragment,
});
