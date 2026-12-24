// Pure function: the panel model gives escaped HTML text and the CSS. No script in the output.
const STATE = {
  red: ['■', 'Waits for you'],
  yellow: ['▲', 'Quiet'],
  green: ['●', 'Working'],
  gray: ['○', 'Not known'],
};

export const CSS = `:root {
  color-scheme: light;
  --text: #1d232b; --soft: #4d5866; --line: #7b8694; --bg: #ffffff; --card: #f5f6f8; --bar: #1f5fae;
  --red: #9b1c1c; --red-bg: #fde8e8; --yellow: #6b4e00; --yellow-bg: #fdf0c2;
  --green: #14622f; --green-bg: #e3f4e8; --gray: #47515e; --gray-bg: #eceef1;
  --gap: 0.5rem; --round: 0.4rem;
}
* { box-sizing: border-box; margin: 0; }
body { padding: var(--gap); background: var(--bg); color: var(--text); font: 0.8125rem/1.4 system-ui, sans-serif; overflow-wrap: anywhere; }
section { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--gap); margin-bottom: var(--gap); }
h2 { font-size: 0.875rem; margin-top: 0.25rem; }
ul { list-style: none; padding: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--gap); }
.row, summary { display: flex; flex-wrap: wrap; gap: 0.25rem var(--gap); align-items: center; justify-content: space-between; }
.meta { color: var(--soft); font-size: 0.75rem; }
.clamp { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.red { --c: var(--red); --cb: var(--red-bg); }
.yellow { --c: var(--yellow); --cb: var(--yellow-bg); }
.green { --c: var(--green); --cb: var(--green-bg); }
.gray { --c: var(--gray); --cb: var(--gray-bg); }
.chip { color: var(--c); background: var(--cb); border: 1px solid currentColor; border-radius: 99px; padding: 0 0.5em; font-size: 0.75rem; white-space: nowrap; }
.wait, .desk { border: 1px solid var(--c); border-left-width: 0.3rem; border-radius: var(--round); padding: var(--gap); }
.wait { background: var(--red-bg); }
.proj { background: var(--card); border-radius: var(--round); padding: var(--gap); }
progress { display: block; width: 100%; height: 0.6rem; margin: 0.25rem 0; appearance: none; border: 1px solid var(--line); border-radius: 99px; overflow: clip; background: var(--bg); }
progress::-webkit-progress-bar { background: transparent; }
progress::-webkit-progress-value { background: var(--bar); }
details { border: 1px solid var(--line); border-radius: var(--round); }
summary { padding: var(--gap); cursor: pointer; justify-content: flex-start; }
summary::before { content: "\\25B8"; }
details[open] > summary::before { content: "\\25BE"; }
summary:focus-visible { outline: 2px solid var(--bar); }
summary b { flex: 1; }
details ul { padding: 0 var(--gap) var(--gap); }
footer { color: var(--soft); font-size: 0.75rem; }
.error { color: var(--red); }
`;

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ENTITIES[c]);

const clock = (ms) => new Date(ms).toTimeString().slice(0, 5); // local HH:MM
const day = (ms) => new Date(ms).toDateString().slice(4);
const duration = (min) => (min < 60 ? `${min} min` : min < 1440 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${Math.floor(min / 1440)} d`);
const chip = (status) => `<span class="chip ${status}"><span aria-hidden="true">${STATE[status][0]}</span> ${STATE[status][1]}</span>`;
const project = (name) => esc(name ?? 'Project not known');
const count = (n, complete) => (complete ? `(${n})` : `(${n} or more)`);
const two = (words) => `<p class="clamp">${esc(words ?? 'Task has no title.')}</p>`; // at most two lines, then "..."

function waitingRow(row, readAt) {
  const age = readAt === null || row.since === null ? -1 : readAt - row.since;
  const ago = age < 0 ? '' : duration(Math.floor(age / 60000));
  const meta = row.from === 'item'
    ? ['Asked', ago && `${ago} ago`, row.by && row.by !== row.project && `by ${esc(row.by)}`].filter(Boolean).join(' ')
    : ago && `Waits ${ago}`;
  return `<li class="wait red"><p class="row"><b>${project(row.project)}</b>${chip('red')}</p>${two(row.text)}<p class="meta">${meta}</p></li>`;
}

function projectRow(row) {
  const counted = row.known && row.state === null;
  const value = !row.known ? 'Progress not known' : counted ? `${row.done} of ${row.total}` : esc(row.state);
  const bar = counted ? `<progress value="${row.done}" max="${row.total}" aria-label="${esc(row.name)}: ${value}"></progress>` : '';
  const about = [row.goal, row.unit].filter(Boolean).map(esc).join(', ');
  const when = !row.known ? '' : row.old ? `Updated ${day(row.updatedAt)}, old.` : `Updated ${clock(row.updatedAt)}.`;
  const meta = [about && `${about}.`, when].filter(Boolean).join(' ');
  return `<li class="proj"><p class="row"><b>${esc(row.name)}</b><span>${value}</span></p>${bar}<p class="meta">${meta}</p></li>`;
}

function deskRow(desk) {
  const work = desk.minutes === null ? 'In work: not known' : `In work ${duration(desk.minutes)}`;
  const quiet = desk.status === 'yellow' && desk.quietMinutes !== null ? `. No report for ${duration(desk.quietMinutes)}.` : '';
  const line = `${work}${quiet}`;
  const meta = desk.from === 'request' ? `${line.replace(/\.?$/, '.')} Last request.` : line;
  return `<li class="desk ${desk.status}"><p class="row"><b>${project(desk.project)}</b>${chip(desk.status)}</p>`
    + `${two(desk.sentence)}<p class="meta">${meta}</p></li>`;
}

const department = (d) => `<details data-key="${esc(d.name)}"><summary><b>${esc(d.name)}</b><span class="meta">${d.working} working</span>${chip(d.status)}</summary>`
  + `<ul>${d.desks.map(deskRow).join('')}</ul></details>`;

// The footer: one line for each computer, then each other source that was not read.
function footerLines(sources) {
  const problems = sources.filter((s) => s.note !== null);
  const computers = new Set(problems.filter((s) => s.name.startsWith('host:')).map((s) => s.name.slice(5)));
  return problems
    // A bot with the name of a computer that is not read adds nothing.
    .filter((s) => !(s.name.startsWith('items:') && computers.has(s.name.slice(6))))
    .map((s) => {
      if (s.name.startsWith('host:')) {
        const name = s.name === 'host:name not known' ? 'A computer' : s.name.slice(5);
        return `${name} is ${s.note === 'off' ? 'off' : 'not read'}. Its agents are not shown.`;
      }
      const words = s.note === 'old' ? `Old data, from ${clock(s.lastGoodAt)}` : s.note === 'not read' ? 'Not read' : s.note;
      return `${s.name}: ${words}`;
    })
    .map((line) => `<li>${esc(line)}</li>`)
    .join('');
}

export function render(model) {
  const { error, readAt, waiting, projects, departments, sources } = model;
  const agents = sources.find((s) => s.name === 'agents');
  const missing = model.waitingComplete && model.departmentsComplete ? '' : ' Some data was not read.';
  const html = [
    error === null ? '' : `<p class="error" role="alert">${esc(error)}</p>`,
    `<section><h2>Waits for you ${count(waiting.length, model.waitingComplete)}</h2>`,
    `<ul>${waiting.map((row) => waitingRow(row, readAt)).join('')}</ul></section>`,
    `<section><h2>Projects</h2><ul>${projects.map(projectRow).join('')}</ul></section>`,
    `<section><h2>Departments ${count(departments.length, model.departmentsComplete)}</h2>`,
    agents?.lastGoodAt === null ? '<p class="meta">Not read</p>' : '',
    `${departments.map(department).join('')}</section>`,
    `<footer><p>${readAt === null ? 'Data: Not read.' : `Data from ${clock(readAt)}.`}${missing}</p>`,
    `<ul>${footerLines(sources)}</ul></footer>`,
  ].join('');
  return { html, css: CSS };
}
