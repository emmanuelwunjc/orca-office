// The focus check of an agent that changes its place or ends. It runs a browser on the demo page:
//   OFFICE_PORT=4790 node tests/serve-demo.js &   then   OFFICE_PORT=4790 node tests/focus-check.js
// A name of a change after the file runs that change only. The exit code is 1 when a row is different.
// The page gets the changed data from a replaced fetch, so each change is immediate. The data is invented.
import { execFileSync } from 'node:child_process';
import { buildModel } from '../src/model.js';
import { page } from '../src/web/page.js';
import { agent, raw, worktree, NOW } from './fixtures/make.js';

const address = `http://127.0.0.1:${process.env.OFFICE_PORT ?? 4748}/#demo`;
const home = (bot, state, id = bot) => worktree([agent({ orcaSessionId: `home-${id}`, paneKey: `pane-${id}`, state })], { repo: 'home', bot, botHome: true });
const worker = (id, department = 'Build') => worktree([agent({ orcaSessionId: id, paneKey: `pane-${id}`, parentPaneKey: 'pane-Baker', taskTitle: `[${department}] Add the print layout.` })], { bot: 'Baker' });
const frame = (...worktrees) => {
  const read = raw({ worktrees, bots: ['Keeper', 'Baker'] });
  return page.fragment(buildModel(read, read.config, NOW));
};
const keeper = home('Keeper', 'working');
const rest = home('Keeper', 'done');
const baker = home('Baker', 'working');
const FRAMES = {
  desk: frame(keeper, baker, worker('w')),
  corner: frame(rest, baker, worker('w')),
  moved: frame(keeper, baker, worker('w', 'QA')),
  pair: frame(keeper, baker, worker('w'), worker('v')),
  other: frame(keeper, baker, worker('v')),
  lone: frame(worker('w')),
  none: frame(),
  fresh: frame(rest, home('Keeper', 'working', 'Keeper-2'), baker, worker('w')),
  two: frame(keeper, home('Keeper', 'working', 'Keeper-2'), baker, worker('w')),
  rested: frame(rest, home('Keeper', 'done', 'Keeper-2'), baker, worker('w')),
};

const ACTIONS = ['Escape', 'Close', 'Tab', 'Shift+Tab'];
const at = (focus, card = 'none') => `${focus} (card: ${card})`;
const NO_BUTTON = 'no card, no button';
// The expected focus: after the change, then after each action.
const TO_CORNER = [at('corner Keeper'), at('corner Keeper'), NO_BUTTON, at('desk w', 'w'), at('desk home-Baker', 'home-Baker')];
const FROM_CORNER = [at('desk home-Keeper', 'home-Keeper'), at('desk home-Keeper'), at('desk home-Keeper'), at('Close of home-Keeper', 'home-Keeper'), at('button', 'home-Keeper')];

// Each change: the data at the start, the key of the desk, and the data after each step.
// `open` and `closed` are the states of the card that run, each with its expected rows.
const CHANGES = {
  'desk to corner': { start: 'desk', key: 'home-Keeper', steps: ['corner'], open: TO_CORNER, closed: TO_CORNER },
  'corner to desk': { start: 'corner', key: 'home-Keeper', steps: ['desk'], open: FROM_CORNER, closed: FROM_CORNER },
  'desk to another room': {
    start: 'desk', key: 'w', steps: ['moved'],
    open: [at('Close of w', 'w'), at('desk w'), at('desk w'), at('page body', 'w'), at('desk w', 'w')],
    closed: [at('desk w'), at('desk w'), NO_BUTTON, at('button'), at('desk home-Baker', 'home-Baker')],
  },
  'the agent ends': { start: 'pair', key: 'w', steps: ['other'], actions: ['Escape'], open: [at('desk v'), at('desk v')] },
  'the last agent ends': { start: 'lone', key: 'w', steps: ['none'], actions: ['Tab'], open: [at('h1'), at('button')] },
  'a new home chat': { start: 'corner', key: 'home-Keeper', steps: ['fresh'], actions: ['Escape'], closed: [at('desk home-Keeper-2'), at('desk home-Keeper-2')] },
  'the second of two desks': {
    start: 'two', key: 'home-Keeper-2', steps: ['rested', 'two'], actions: ['Escape'],
    open: [at('desk home-Keeper-2', 'home-Keeper-2'), at('desk home-Keeper-2')],
  },
  'a card from a pointer at rest': { start: 'desk', key: 'w', steps: [], actions: ['Escape'], pointer: true, open: [at('page body', 'w'), at('page body')] },
};
const only = process.argv[2];
if (only !== undefined && !Object.hasOwn(CHANGES, only)) throw new Error(`no change "${only}". The changes: ${Object.keys(CHANGES).join(', ')}`);

const session = `focus-check-${process.pid}`; // two runs at the same time do not share a browser
const browser = (...args) => execFileSync('npx', ['-y', 'agent-browser', '--session', session, ...args], { encoding: 'utf8' });
const run = (code) => JSON.parse(browser('eval', code));
const HELPERS = `
  const wait = () => new Promise((ok) => setTimeout(ok, 150));
  const show = async (html) => { window.fetch = async () => new Response(html); document.dispatchEvent(new Event('visibilitychange')); await wait(); };
  const here = () => {
    const node = document.activeElement;
    const card = document.querySelector('.card:popover-open');
    const focus = node === document.body ? 'page body'
      : node.matches('.desk') ? 'desk ' + node.dataset.key
      : node.matches('.close') ? 'Close of ' + node.closest('.card').dataset.key
      : node.matches('.corner li') ? 'corner ' + node.dataset.key.slice(6)
      : node.tagName.toLowerCase();
    return { focus, card: card ? card.dataset.key : 'none' };
  };`;
const inPage = (body) => run(`(async () => {${HELPERS}\n${body}\nreturn here(); })()`);

// Card open: Enter on the desk, so the focus is on "Close". Card closed: the same, then Escape.
// The corner has no card: there the closed case starts on the corner item.
// With a pointer, the focus stays on the page body and the pointer rests on the desk.
function setUp({ start, key, steps, pointer }, open) {
  if (pointer) {
    return inPage(`await wait(); await show(${JSON.stringify(FRAMES[start])});
      document.querySelector('.desk[data-key="${key}"]').dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
      await wait(); await wait();`); // longer than the time before a card opens
  }
  const fromCorner = start === 'corner';
  const first = fromCorner && open ? 'desk' : start;
  const enter = fromCorner && !open ? `document.querySelector('.corner li[data-key="quiet:Keeper"]').focus();`
    : `const desk = document.querySelector('.desk[data-key="${key}"]'); desk.focus(); desk.click(); await wait();`;
  const shut = open || fromCorner ? '' : `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait();`;
  const then = [...(fromCorner && open ? ['corner'] : []), ...steps];
  return inPage(`await wait(); await show(${JSON.stringify(FRAMES[first])}); ${enter} await wait(); ${shut}
    ${then.map((name) => `await show(${JSON.stringify(FRAMES[name])});`).join(' ')}`);
}

function act(action) {
  if (action === 'Escape') return inPage(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait();`);
  if (action === 'Close') return inPage(`const button = document.querySelector('.card:popover-open .close'); if (!button) return { focus: 'no card, no button' }; button.click(); await wait();`);
  browser('press', action);
  return run(`(() => {${HELPERS} return here(); })()`); // no wait: the press command can hide the tab
}

const say = ({ focus, card }) => (card ? at(focus, card) : focus);
let rows = 0;
let different = 0;
try {
  for (const [name, change] of Object.entries(CHANGES)) {
    if (only !== undefined && name !== only) continue;
    for (const state of ['open', 'closed']) {
      if (!change[state]) continue;
      const [atChange, ...atAction] = change[state];
      for (const [i, action] of (change.actions ?? ACTIONS).entries()) {
        browser('open', 'about:blank');
        browser('open', address);
        browser('set', 'viewport', '1440', '900');
        const before = say(setUp(change, state === 'open'));
        const after = say(act(action));
        const good = before === atChange && after === atAction[i];
        rows += 1;
        different += good ? 0 : 1;
        console.log(`| ${name} | ${state} | ${before} | ${action} | ${after} |`);
        if (!good) console.log(`  different. Expected: | ${atChange} | ${action} | ${atAction[i]} |`);
      }
    }
  }
} finally {
  browser('close');
}
console.log(`${rows} rows, ${different} different`);
if (different) process.exitCode = 1;
