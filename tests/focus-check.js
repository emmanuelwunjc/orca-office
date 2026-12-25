// The focus check of an agent that changes its place. It runs a browser on the demo page:
//   OFFICE_PORT=4790 node tests/serve-demo.js &   then   OFFICE_PORT=4790 node tests/focus-check.js
// The page gets the changed data from a replaced fetch, so each change is immediate. The data is invented.
import { execFileSync } from 'node:child_process';
import { buildModel } from '../src/model.js';
import { page } from '../src/web/page.js';
import { agent, raw, worktree, NOW } from './fixtures/make.js';

const address = `http://127.0.0.1:${process.env.OFFICE_PORT ?? 4748}/#demo`;
const home = (bot, state) => worktree([agent({ orcaSessionId: `home-${bot}`, paneKey: `pane-${bot}`, state })], { repo: 'home', bot, botHome: true });
const worker = (department) => worktree([agent({ orcaSessionId: 'w', parentPaneKey: 'pane-Baker', taskTitle: `[${department}] Add the print layout.` })], { bot: 'Baker' });
const frame = (keeper, department) => {
  const read = raw({ worktrees: [home('Keeper', keeper), home('Baker', 'working'), worker(department)], bots: ['Keeper', 'Baker'] });
  return page.fragment(buildModel(read, read.config, NOW));
};
const FRAMES = { desk: frame('working', 'Build'), corner: frame('done', 'Build'), moved: frame('working', 'QA') };

// Each change: the data at the start, the key of the desk, and the data after each step.
const CHANGES = {
  'desk to corner': { start: 'desk', key: 'home-Keeper', steps: ['corner'] },
  'corner to desk': { start: 'corner', key: 'home-Keeper', steps: ['desk'] },
  'desk to another room': { start: 'desk', key: 'w', steps: ['moved'] },
};
const ACTIONS = ['Escape', 'Close', 'Tab', 'Shift+Tab'];

const browser = (...args) => execFileSync('npx', ['-y', 'agent-browser', '--session', 'focus-check', ...args], { encoding: 'utf8' });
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
function setUp({ start, key, steps }, open) {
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

for (const [name, change] of Object.entries(CHANGES)) {
  for (const open of [true, false]) {
    for (const action of ACTIONS) {
      browser('open', 'about:blank');
      browser('open', address);
      browser('set', 'viewport', '1440', '900');
      const before = setUp(change, open);
      const after = act(action);
      console.log(`| ${name} | ${open ? 'open' : 'closed'} | ${before.focus} (card: ${before.card}) | ${action} | ${after.focus}${after.card ? ` (card: ${after.card})` : ''} |`);
    }
  }
}
browser('close');
