// The real server with invented data: node tests/serve-demo.js [agents] [stop-after=N]
// 5, 14 and 28 agents are fixed offices with all departments of config.example.json. Other numbers change at each read.
// A fixed office also has leads with nothing to do, a finished home chat and finished workers.
// Address: http://127.0.0.1:4748/#demo (OFFICE_PORT changes the port). It does not read or make the real key file.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { createCollector } from '../src/collect.js';
import { createOfficeServer } from '../src/web/server.js';
import { page } from '../src/web/page.js';
import { agent, item, worktree, psReply, botsReply, itemsReply, MIN } from './fixtures/make.js';

const [, , size = '14', stop = ''] = process.argv;
const port = Number(process.env.OFFICE_PORT ?? 4748);
const after = stop.startsWith('stop-after=') ? Number(stop.slice(11)) : Infinity;
const PROJECTS = ['lighthouse', 'year-book', 'kite-days'];
const WORK = ['[Build] Add the print layout.', '[Review] K62 round 2: check only the fix', '[Build] Draw the map of the harbor and the three small islands next to it.', '[QA] #12: fix the date', '[Security] Check two licenses', '[Release] PR 34 - add a print view', '[Intake] Write the help page'];
const CONFIG = {
  departments: JSON.parse(readFileSync(new URL('../config.example.json', import.meta.url), 'utf8')).departments,
  bots: { Checker: 'Review' },
  projects: { lighthouse: 'Lighthouse', 'year-book': 'Year Book', 'kite-days': 'Kite Days' },
  progress: ['Lighthouse', 'Year Book'],
  ticketPrefixes: ['K'],
};

// A fixed office: the number of agents in each department, and the states of the ones that do not work.
const BOTS = ['Keeper', 'Baker', 'Porter', 'Gardener', 'Sailor'];
// Miller has a finished chat and nothing to do, Weaver has no chat: both are in the quiet corner.
// Cooper has a finished chat and an open question: its desk says "Done".
const ALL_BOTS = [...BOTS, 'Miller', 'Weaver', 'Cooper'];
const FINISHED = ['[Build] Fold the old map', '[QA] Try the print button', '[Review] Read the club rules', '[Intake] File the photo list', '[Cloud] Rotate the sample logs'];
const STEPS = ['Read', 'Edit', 'Bash'];
const WORDS = ['The draft is ready. I check the margins next.', 'Two tests pass. One case of an empty list is left to write, then I run the full set again and compare the two printed pages line by line before I report here.'];
const TITLES = {
  Leads: ['Plan the spring release', 'Order the paper samples', 'Sort the open questions', 'Update the club calendar', 'Draw the next harbor map'],
  Review: ['Check the print layout', 'Read the new help page', 'Compare the two maps'],
  QA: ['Test the export button', 'Try the small screen', 'Repeat the date fix', 'Test the search box'],
  Build: ['Add the print layout', 'Fix the date on page two', 'Draw the harbor map', 'Make the list sortable', 'Add a back button', 'Resize the photos'],
  Security: ['Check two licenses'],
  Release: ['Write the release notes', 'Put the page online'],
  Cloud: ['Clean the old test files'],
  Communication: ['Draft the news letter', 'Answer the club mail'],
  Intake: ['Sort the new ideas', 'Copy the meeting notes', 'List the missing photos'],
  'Not sure': ['Look at the odd folder'],
};
const OFFICES = {
  5: { counts: { Leads: 1, Review: 2, Build: 2 }, states: { 'Build 0': 'waiting', 'Review 1': 'quiet' } },
  14: {
    counts: { Leads: 3, Review: 2, QA: 2, Build: 4, Release: 1, Intake: 2 },
    states: { 'QA 1': 'waiting', 'Build 2': 'quiet', 'Intake 0': 'silent' },
  },
  28: {
    counts: { Leads: 5, Review: 3, QA: 4, Build: 6, Security: 1, Release: 2, Cloud: 1, Communication: 2, Intake: 3, 'Not sure': 1 },
    states: { 'QA 1': 'waiting', 'Release 0': 'waiting', 'Build 2': 'quiet', 'Review 2': 'quiet', 'Intake 0': 'silent', 'Cloud 0': 'silent' },
  },
};

const made = (id, title, state, age, now, parent = 'lead') => agent({
  orcaSessionId: id,
  paneKey: `pane-${id}`,
  parentPaneKey: parent,
  toolName: STEPS[age % STEPS.length],
  lastAssistantMessage: WORDS[age % WORDS.length],
  taskTitle: title,
  state: state === 'quiet' || state === 'silent' ? 'working' : state,
  stateStartedAt: now - age * MIN,
  updatedAt: state === 'silent' ? undefined : now - (state === 'quiet' ? 40 : 1) * MIN, // no report time: not known
});

function fixed({ counts, states }, now) {
  let at = 0;
  const atWork = Object.entries(counts).flatMap(([department, count]) => Array.from({ length: count }, (_, i) => {
    at += 1;
    const lead = department === 'Leads';
    const title = lead || department === 'Not sure' ? TITLES[department][i] : `[${department}] ${TITLES[department][i]}`;
    const bot = BOTS[lead ? i : at % counts.Leads];
    const one = made(`demo-${at}`, title, states[`${department} ${i}`] ?? 'working', at + 2, now, lead ? '' : `pane-home-${bot}`);
    return worktree([lead ? { ...one, paneKey: `pane-home-${bot}` } : one],
      lead ? { repo: 'home', bot, botHome: true } : { repo: PROJECTS[at % PROJECTS.length], bot });
  }));
  const home = (bot, title) => worktree([made(`home-${bot}`, title, 'done', 5, now, '')], { repo: 'home', bot, botHome: true });
  const finished = FINISHED.map((title, i) => made(`done-${i}`, title, 'done', 4 + i * 9, now));
  return [...atWork, home('Miller', 'Sort the spare keys'), home('Cooper', 'Pick the cover picture'), worktree(finished, { repo: PROJECTS[0] })];
}

let reads = 0;
const office = Object.hasOwn(OFFICES, size) ? OFFICES[size] : null;
// Each worker has a state of its own. One agent changes its state at each read.
const states = Array.from({ length: Number(size) }, (_, i) => ['working', 'working', 'waiting', 'working', 'quiet', 'silent'][i % 6]);
const changing = (now) => PROJECTS.map((repo, at) => worktree(states.map((state, i) => made(`demo-${i}`, WORK[i % WORK.length], state, i + 2, now))
  .filter((_, i) => i % PROJECTS.length === at), { repo, bot: at === 1 ? 'Checker' : 'Keeper' }));

async function run(argv) {
  const [, noun, verb] = argv;
  if (noun === 'worktree') {
    reads += 1;
    if (reads > 1 && !office) {
      const at = reads % states.length;
      states[at] = states[at] === 'working' ? 'waiting' : 'working';
    }
  }
  if (reads > after) throw new Error('demo: the read fails');
  const now = Date.now();
  if (noun === 'worktree') return JSON.stringify(psReply(office ? fixed(office, now) : changing(now)));
  if (verb === 'list') return JSON.stringify(botsReply(office ? ALL_BOTS : undefined));
  const ask = (title, chat) => itemsReply([item({ title, chat: { id: chat }, updatedAt: now - 12 * MIN })]);
  if (!office) return JSON.stringify(ask('Choose the title of the first page.', 'demo-0'));
  return JSON.stringify(argv[argv.indexOf('--bot') + 1] === 'Cooper' ? ask('Choose one of the two covers.', 'home-Cooper') : itemsReply([]));
}

const files = {
  'config.json': JSON.stringify(CONFIG),
  'Lighthouse.json': JSON.stringify({ goal: 'First release', unit: 'tasks', done: 9, total: 20, updatedAt: new Date().toISOString() }),
  'Year Book.json': JSON.stringify({ state: 'Almost complete', updatedAt: new Date().toISOString() }),
};
const collector = createCollector({ run, readText: async (path) => files[basename(path)], home: '/demo' });
await createOfficeServer({ collector, page, port, key: 'demo' }).listen();
console.log(`demo: http://127.0.0.1:${port}/#demo`);
