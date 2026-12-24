// The real server with invented data: node tests/serve-demo.js [agents] [stop-after=N]
// Address: http://127.0.0.1:4748/#demo. It does not read or make the real key file.
import { createCollector } from '../src/collect.js';
import { createOfficeServer } from '../src/web/server.js';
import { page } from '../src/web/page.js';
import { agent, item, worktree, psReply, botsReply, itemsReply, MIN } from './fixtures/make.js';

const [, , size = '14', stop = ''] = process.argv;
const after = stop.startsWith('stop-after=') ? Number(stop.slice(11)) : Infinity;
const PROJECTS = ['lighthouse', 'year-book', 'kite-days'];
const WORK = ['Add the print layout.', 'K62 round 2: check only the fix', 'Draw the map of the harbor and the three small islands next to it.', '#12: fix the date', 'Check two licenses', 'PR 34 - add a print view', 'Write the help page'];
const CONFIG = {
  departments: ['Leads', 'Build', 'Review', 'QA'],
  bots: { Checker: 'Review' },
  projects: { lighthouse: 'Lighthouse', 'year-book': 'Year Book', 'kite-days': 'Kite Days' },
  progress: ['Lighthouse', 'Year Book'],
  ticketPrefixes: ['K'],
};

let reads = 0;
// Each worker has a state of its own. One agent changes its state at each read.
const states = Array.from({ length: Number(size) }, (_, i) => ['working', 'working', 'waiting', 'working', 'quiet', 'silent'][i % 6]);
const worktrees = (now) => PROJECTS.map((repo, at) => worktree(states.map((state, i) => agent({
  orcaSessionId: `demo-${i}`,
  parentPaneKey: 'lead',
  taskTitle: WORK[i % WORK.length],
  state: state === 'quiet' || state === 'silent' ? 'working' : state,
  stateStartedAt: now - (i + 2) * MIN,
  updatedAt: state === 'silent' ? undefined : now - (state === 'quiet' ? 40 : 1) * MIN, // no report time: not known
})).filter((_, i) => i % PROJECTS.length === at), { repo, bot: at === 1 ? 'Checker' : 'Keeper' }));

async function run([, noun, verb]) {
  if (noun === 'worktree') {
    reads += 1;
    if (reads > 1) {
      const at = reads % states.length;
      states[at] = states[at] === 'working' ? 'waiting' : 'working';
    }
  }
  if (reads > after) throw new Error('demo: the read fails');
  const now = Date.now();
  if (noun === 'worktree') return JSON.stringify(psReply(worktrees(now)));
  if (verb === 'list') return JSON.stringify(botsReply());
  return JSON.stringify(itemsReply([item({ title: 'Choose the title of the first page.', chat: { id: 'demo-0' }, updatedAt: now - 12 * MIN })]));
}

const files = {
  'config.json': JSON.stringify(CONFIG),
  'Lighthouse.json': JSON.stringify({ goal: 'First release', unit: 'tasks', done: 9, total: 20, updatedAt: new Date().toISOString() }),
  'Year Book.json': JSON.stringify({ state: 'Almost complete', updatedAt: new Date().toISOString() }),
};
const collector = createCollector({ run, readText: async (path) => files[path.split('/').at(-1)], home: '/demo' });
await createOfficeServer({ collector, page, port: 4748, key: 'demo' }).listen();
console.log('demo: http://127.0.0.1:4748/#demo');
