// The office page. Pure: a model gives escaped HTML. The shell stays; the fragment holds the data parts.
import { readFileSync } from 'node:fs';
import { INTERVALS } from '../collect.js';
import { dog, dogCss } from './dog.mjs';
import { scene } from './scene.mjs';
import { coffeeCorner, furniture, job, plant, quietCorner, windowPane, HUES, LEADS, NOT_SURE } from './rooms.mjs';

const STATE = { red: ['■', 'Waits'], yellow: ['▲', 'Quiet'], gray: ['○', 'Not known'], green: ['●', 'Works'], done: ['✓', 'Chat done'] };
const ORDER = Object.keys(STATE); // waiting first, then quiet, not known, at work, done
const FULL = 40; // a title up to this length always shows in full
const ROOMY = 20; // with this many agents or fewer, each open room has a larger piece of furniture

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ENTITIES[c]);
const bdi = (v) => `<bdi>${esc(v)}</bdi>`; // text from outside
const clock = (ms) => new Date(ms).toTimeString().slice(0, 5); // local HH:MM
const duration = (min) => (min < 60 ? `${min} min` : min < 1440 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${Math.floor(min / 1440)} d`);
const project = (name) => bdi(name ?? 'Project not known');
const mark = (status, extra = '') => `<span class="mark${extra}"><span aria-hidden="true">${STATE[status][0]}</span> ${STATE[status][1]}</span>`;
// The second mark shows only when the page is old (style.css). A finished chat stays finished.
const marks = (status) => mark(status) + (status === 'done' ? '' : mark('gray', ' was'));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
// With a computer that is not read, each count says its computer.
const where = (model) => (model.partial ? ' on this computer' : '');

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
function cell(desk) {
  const lead = desk.department === LEADS;
  const about = [project(desk.project), ...desk.tags.map(bdi)];
  const title = [...desk.task].length > FULL ? 'task long' : 'task';
  return `<li class="cell" data-key="cell:${esc(desk.key)}"><button type="button" class="desk ${desk.status}" data-key="${esc(desk.key)}" aria-pressed="false">`
    + `${marks(desk.status)}${sr(bdi(desk.department))}${scene(desk.status)}<span class="sr">, </span><span class="${title}">${bdi(desk.task)}</span>`
    + (lead ? `<span class="name"><span class="sr">, </span>${small(about)}${desk.agents === null ? '' : `<span class="crew">, ${plural(desk.agents, 'agent')}${desk.where}</span>`}</span>` : sr(small(about)))
    + '</button></li>';
}

// An empty room says "Closed", or "Not known" when the read is not complete. The Leads room is never closed.
function room({ name, hue, desks, complete, roomy, corner = '' }) {
  const lead = name === LEADS;
  const closed = !lead && desks.length === 0;
  const unknown = !complete && desks.length === 0;
  // A closed room carries both words. style.css shows "Not known" when the page is old.
  const word = unknown ? 'Not known' : closed ? '<span class="now">Closed</span><span class="was">Not known</span>' : null;
  const cls = `room${lead ? ' lead' : ''}${closed ? ' empty' : ''}`;
  return `<section class="${cls}" data-key="room:${esc(name)}:${hue}" data-hue="${hue}" aria-label="${esc(name)}">`
    + `<header class="sign" data-key="sign"><h3>${bdi(name)}</h3><p>${word ?? job(name)}</p>${closed ? '' : plant}</header>`
    + (closed ? `<div class="faded" data-key="faded">${furniture(name)}</div>`
      : `<ul class="desks" data-key="desks">${desks.map(cell).join('')}</ul>`)
    + (lead ? `${corner}<div class="table" data-key="table">${furniture(name)}</div>` : '')
    + (roomy && !lead && !closed ? `<div class="piece" data-key="piece">${furniture(name)}</div>` : '')
    + '</section>';
}

// A lead with nothing to do: a sleeping dog and its name. With no home chat its state is not known.
// Each mark names the computer of the bot when more than one computer is known.
const quietKey = (name, host) => (host === null ? `quiet:${name}` : `quiet-host:${host.length}:${host}:${name}`);
const quietBot = (showLocalWhere) => ({ name, host = null, chat, desks }) => `<li data-key="${esc(quietKey(name, host))}" data-desks="${esc(desks.join(' '))}" tabindex="-1">${dog('yellow')}<span>${bdi(name)}</span>`
  + `${host !== null ? ` <span>On ${bdi(host)}</span>` : showLocalWhere ? ' <span>On this computer</span>' : ''}${chat ? '' : ` ${mark('gray')}`}</li>`;

const coffee = ({ count, titles, more }, place) => coffeeCorner(count, [
  ...titles.map(bdi),
  ...(more ? [`and ${more} more`] : []),
], place);

// The Leads room, then the open rooms in lines, then the empty rooms in a side column.
function office(model, desks) {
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
    corner: name === LEADS && model.corner?.length ? quietCorner(model.corner.map(quietBot(showLocalWhere))) : '',
  }) + (name === LEADS && model.coffee?.count ? coffee(model.coffee, where(model)) : '');
  const occupied = (name) => name === LEADS || desks.some((d) => d.department === name);
  const shut = names.filter((name) => !occupied(name));
  return `<div class="open" data-key="open">${names.filter(occupied).map(draw).join('')}</div>`
    + (shut.length ? `<div class="shut" data-key="shut">${shut.map(draw).join('')}</div>` : '');
}

// Desks per state. Not shown when the read is not complete.
function tally(desks) {
  const counts = ORDER.filter((status) => status !== 'done').map((status) => {
    const count = desks.filter((d) => d.status === status).length;
    const cls = count ? status : 'none';
    return `<span class="mark ${cls}"><span aria-hidden="true">${STATE[status][0]}</span> ${count} ${STATE[status][1]}</span>`;
  });
  return `<p class="tally" data-key="tally">${counts.join(' ')}</p>`;
}

// The card of a desk. Each part has its own key, so an update changes only the part that is new.
function detail(desk) {
  const fact = (key, text) => (text ? `<p class="meta" data-key="${key}">${text}</p>` : '');
  const done = desk.status === 'done';
  const lead = desk.department === LEADS;
  const known = (value) => value !== null;
  return `<div class="card detail ${desk.status}" popover="manual" role="dialog" aria-label="Desk details: ${esc(desk.task)}, ${esc(desk.project ?? 'Project not known')}" data-key="${esc(desk.key)}">`
    + `<header data-key="head"><h2>${project(desk.project)} ${marks(desk.status)}</h2></header>`
    + '<button type="button" class="close" data-key="close">Close</button>'
    + `<p data-key="task">${bdi(desk.sentence ?? desk.task)}</p>`
    + fact('department', `${bdi(desk.department)}, ${desk.reason}`)
    + fact('job', desk.jobFrom && `Job from ${bdi(desk.jobFrom)}`)
    + fact('agents', known(desk.agents) && `Agents now: ${desk.agents}${desk.where}`)
    + fact('items', known(desk.openItems) && `Needs you or in progress: ${desk.openItems}`)
    + fact('work', done ? 'Chat finished' : desk.minutes === null ? 'In work: not known' : `In work ${duration(desk.minutes)}`)
    + fact('from', desk.from === 'request' && 'Last request')
    + fact('more', !lead && desk.more > 0 && `${desk.more} more in progress`)
    + fact('tool', desk.tool && `Last step: ${bdi(desk.tool)}`)
    + fact('report', known(desk.quietMinutes) && `Last report: ${duration(desk.quietMinutes)} ago`)
    + fact('words', desk.words && `Last words: ${bdi(desk.words)}`)
    + '</div>';
}

function waitRow(row, readAt, prefixes) {
  const { task, tags } = splitTitle(row.text ?? 'Task has no title.', prefixes);
  const ago = row.since === null || readAt === null || row.since > readAt ? '' : ` ${duration(Math.floor((readAt - row.since) / 60000))}`;
  return `<li class="wait" data-key="${esc(row.key)}"><p><b><span aria-hidden="true">■</span> ${project(row.project)}</b> <span class="meta">${row.from === 'item' ? 'Asked' : 'Waits'}${ago}</span></p>`
    + `<p>${small([bdi(task), ...tags.map(bdi)])}</p></li>`;
}

function bar(row, at) {
  const counted = row.known && row.state === null;
  const value = !row.known ? 'Not known' : counted ? `${row.done} of ${row.total}${row.unit ? ` ${bdi(row.unit)}` : ''}` : bdi(row.state);
  return `<li class="bar" data-key="project:${at}"><p><b>${bdi(row.name)}</b><span>${value}${row.old ? ' (old)' : ''}</span></p>`
    + (counted ? `<progress value="${row.done}" max="${row.total}" aria-label="${esc(row.name)}: ${row.done} of ${row.total}"></progress>` : '')
    + '</li>';
}

// What was not read, and what is old: computers by name, then the other sources.
function problems(sources) {
  return sources
    .filter((s) => s.note !== null)
    .map((s) => {
      if (!s.name.startsWith('host:')) {
        const [kind, ...rest] = s.name.split(':');
        const words = s.note === 'old' ? `Old data, from ${clock(s.lastGoodAt)}` : s.note === 'not read' ? 'Not read' : s.note;
        return `${kind}${rest.length ? `:${bdi(rest.join(':'))}` : ''}: ${words}`;
      }
      const name = s.name === 'host:name not known' ? 'A computer' : bdi(s.name.slice(5));
      if (s.note === 'off' || s.note === 'not read') return `${name} is ${s.note}`;
      const words = s.note === 'old' ? `Old data, from ${clock(s.lastGoodAt)}` : s.note;
      return `${name}: ${words}`;
    });
}

function desksOf(model) {
  const seen = new Set();
  return [...model.departments.flatMap((d) => d.desks.map((desk) => ({ ...desk, department: d.name }))), ...model.homeDesks]
    .sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status))
    .map((desk, at) => ({
      ...desk,
      ...splitTitle(desk.sentence ?? 'Task has no title.', model.ticketPrefixes),
      key: desk.key ?? `desk:${at}`,
      where: where(model),
    }))
    .filter((desk) => !seen.has(desk.key) && seen.add(desk.key)); // one session, one desk
}

export function fragment(model) {
  const { error, readAt, waiting, projects, sources, departmentsComplete } = model;
  const agentsAt = sources.find((s) => s.name === 'agents')?.lastGoodAt ?? null;
  const known = agentsAt !== null; // with no agent data there is no room, and never a count of zero
  const desks = known ? desksOf(model) : [];
  const active = desks.filter((d) => d.status !== 'done' && (!model.partial || d.host === null)).length;
  const count = !known ? 'No data yet.' : departmentsComplete || model.partial ? `${plural(active, 'agent')}${where(model)}.` : '';
  const head = [...problems(sources), readAt === null ? 'Not read' : `Data from ${clock(readAt)}`].join('. ');
  return [
    `<div data-from="head" data-at="${agentsAt ?? ''}">`,
    error === null ? '' : `<p class="error" data-key="error">${esc(error)}</p>`,
    count ? `<p class="meta" data-key="agents">${count}</p>` : '',
    known && departmentsComplete ? tally(desks) : '',
    `<p class="meta" data-key="head">${head}.</p></div>`,
    `<h2 data-from="count"><span data-key="count">Waits for you (${waiting.length}${model.waitingComplete ? '' : ' or more'})</span></h2>`,
    `<ul data-from="waits">${waiting.map((row) => waitRow(row, readAt, model.ticketPrefixes)).join('')}</ul>`,
    `<ul data-from="projects">${projects.map(bar).join('')}</ul>`,
    `<div data-from="window">${known && readAt !== null ? `<div data-key="pane">${windowPane(readAt)}</div>` : ''}</div>`,
    `<div data-from="details">${[...desks].sort((a, b) => (a.key < b.key ? -1 : 1)).map(detail).join('')}</div>`,
    `<div data-from="rooms">${known ? office(model, desks) : ''}</div>`,
  ].join('');
}

const SHELL = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Office</title><link rel="stylesheet" href="/app.css"><script type="module" src="/app.js"></script></head><body>
<main id="app" data-every="${INTERVALS.agents + 1000}">
<header><h1>Office</h1><div data-part="head"></div></header>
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
  fragment,
});
