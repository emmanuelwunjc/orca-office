// The office page. Pure: a model gives escaped HTML. The shell stays; the fragment holds the data parts.
import { readFileSync } from 'node:fs';
import { INTERVALS } from '../collect.js';
import { dogCss } from './dog.mjs';
import { scene } from './scene.mjs';

const STATE = { red: ['■', 'Waits'], yellow: ['▲', 'Quiet'], gray: ['○', 'Not known'], green: ['●', 'Works'] };
const ORDER = Object.keys(STATE); // waiting first, then quiet, not known, at work
const CELLS = 9;

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ENTITIES[c]);
const bdi = (v) => `<bdi>${esc(v)}</bdi>`; // text from outside
const clock = (ms) => new Date(ms).toTimeString().slice(0, 5); // local HH:MM
const duration = (min) => (min < 60 ? `${min} min` : min < 1440 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${Math.floor(min / 1440)} d`);
const project = (name) => bdi(name ?? 'Project not known');
const mark = (status, extra = '') => `<span class="mark${extra}"><span aria-hidden="true">${STATE[status][0]}</span> ${STATE[status][1]}</span>`;
// The second mark shows only when the page is old (style.css).
const marks = (status) => mark(status) + mark('gray', ' was');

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

function cell(desk, at) {
  if (!desk) {
    return `<li class="cell free" data-key="free:${at}" aria-label="Free desk"><div class="place"><span class="top" aria-hidden="true">&nbsp;</span>${scene('free')}`
      + '<span class="front" aria-hidden="true"><span class="task"></span><span class="project">&nbsp;</span></span><span class="legs"></span></div></li>';
  }
  const line = [project(desk.project), ...desk.tags.map(bdi), ...(desk.more ? [`+${desk.more} more`] : [])];
  return `<li class="cell" data-key="cell:${esc(desk.key)}"><button type="button" class="desk ${desk.status}" data-key="${esc(desk.key)}" aria-pressed="false" aria-controls="details">`
    + `<span class="top">${marks(desk.status)}<span class="dept">${bdi(desk.department)}</span></span>${scene(desk.status)}`
    + `<span class="front"><span class="task">${bdi(desk.task)}</span><span class="project">${small(line)}</span></span><span class="legs" aria-hidden="true"></span></button></li>`;
}

function detail(desk) {
  const notes = [
    bdi(desk.department),
    desk.minutes === null ? 'In work: not known' : `In work ${duration(desk.minutes)}`,
    desk.status === 'yellow' && desk.quietMinutes !== null && `No report for ${duration(desk.quietMinutes)}`,
    desk.from === 'request' && 'Last request',
    desk.more > 0 && `${desk.more} more in progress`,
  ].filter(Boolean).join('. ');
  return `<div class="detail ${desk.status}" data-key="${esc(desk.key)}" hidden><h2>${project(desk.project)} ${marks(desk.status)}</h2>`
    + `<p>${bdi(desk.sentence ?? desk.task)}</p><p class="meta">${notes}.</p></div>`;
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
  const hosts = new Set(sources.filter((s) => s.name.startsWith('host:')).map((s) => s.name.slice(5)));
  return sources
    .filter((s) => s.note !== null && !(s.name.startsWith('items:') && hosts.has(s.name.slice(6))))
    .map((s) => {
      if (!s.name.startsWith('host:')) {
        const [kind, ...rest] = s.name.split(':');
        const words = s.note === 'old' ? `Old data, from ${clock(s.lastGoodAt)}` : s.note === 'not read' ? 'Not read' : s.note;
        return `${kind}${rest.length ? `:${bdi(rest.join(':'))}` : ''}: ${words}`;
      }
      const name = s.name === 'host:name not known' ? 'A computer' : bdi(s.name.slice(5));
      return `${name} is ${s.note === 'off' ? 'off' : 'not read'}`;
    });
}

function desksOf(model) {
  const seen = new Set();
  return model.departments
    .flatMap((d) => d.desks.map((desk) => ({ ...desk, department: d.name })))
    .sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status))
    .map((desk, at) => ({
      ...desk,
      ...splitTitle(desk.sentence ?? 'Task has no title.', model.ticketPrefixes),
      key: desk.key ?? `desk:${at}`,
    }))
    .filter((desk) => !seen.has(desk.key) && seen.add(desk.key)); // one session, one desk
}

export function fragment(model) {
  const { error, readAt, waiting, projects, sources } = model;
  const agentsAt = sources.find((s) => s.name === 'agents')?.lastGoodAt ?? null;
  const desks = agentsAt === null ? [] : desksOf(model);
  const rooms = agentsAt === null ? 0 : Math.max(1, Math.ceil(desks.length / CELLS));
  const count = agentsAt === null ? 'No data yet' : `${desks.length} ${desks.length === 1 ? 'agent' : 'agents'}`;
  const head = [...problems(sources), readAt === null ? 'Not read' : `Data from ${clock(readAt)}`].join('. ');
  return [
    `<div data-from="head" data-at="${agentsAt ?? ''}" data-view="${rooms > 1 ? 'many' : 'one'}">`,
    error === null ? '' : `<p class="error" data-key="error">${esc(error)}</p>`,
    `<p class="meta" data-key="agents">${count}.</p><p class="meta" data-key="head">${head}.</p></div>`,
    `<h2 data-from="count"><span data-key="count">Waits for you (${waiting.length}${model.waitingComplete ? '' : ' or more'})</span></h2>`,
    `<ul data-from="waits">${waiting.map((row) => waitRow(row, readAt, model.ticketPrefixes)).join('')}</ul>`,
    `<ul data-from="projects">${projects.map(bar).join('')}</ul>`,
    `<div data-from="details">${desks.map(detail).join('')}</div>`,
    '<div data-from="rooms">',
    ...Array.from({ length: rooms }, (_, r) => `<ul class="room" data-key="room:${r}" aria-label="Room ${r + 1}">`
      + `${Array.from({ length: CELLS }, (_, i) => cell(desks[r * CELLS + i], r * CELLS + i)).join('')}</ul>`),
    '</div>',
  ].join('');
}

const SHELL = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Office</title><link rel="stylesheet" href="/app.css"><script type="module" src="/app.js"></script></head><body>
<main id="app" class="one" data-every="${INTERVALS.agents + 1000}">
<header><h1>Office</h1><div data-part="head"></div></header>
<p id="line" role="status">Reading.</p>
<section class="waits"><h2 data-part="count"></h2><ul data-part="waits"></ul></section>
<section class="projects"><h2>Projects</h2><ul data-part="projects"></ul></section>
<aside id="details" aria-live="polite" aria-label="Desk details"><p id="none" class="meta">Select a desk.</p><div data-part="details"></div></aside>
<div class="floor"><div class="rooms" data-part="rooms"></div></div>
</main></body></html>`;

const file = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');

export const page = Object.freeze({
  shell: SHELL,
  css: `${file('./style.css')}${dogCss}\n`,
  js: file('./client.js'),
  fragment,
});
