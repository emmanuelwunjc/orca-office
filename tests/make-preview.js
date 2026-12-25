// Writes one page from render() and an invented model: node tests/make-preview.js preview.html
import { writeFileSync } from 'node:fs';
import { buildModel } from '../src/model.js';
import { render } from '../src/render.js';
import { NOW, MIN, CONFIG, agent, worktree, item, raw } from './fixtures/make.js';

const at = (min) => new Date(NOW - min * MIN).toISOString();
const desk = (id, title, min, over = {}) => agent({ orcaSessionId: id, taskTitle: title, conversationName: '', stateStartedAt: NOW - min * MIN, ...over });
const home = (bot, agents) => worktree(agents, { repo: 'home', bot, botHome: true });
const built = (repo, agents) => worktree(agents, { repo, bot: 'Keeper' });

// An invented office, with one computer that is off.
export function previewModel() {
  const input = raw({
    config: { ...CONFIG, projects: { 'lighthouse-repo': 'Lighthouse', 'year-book': 'Year Book' } },
    worktrees: [
      home('Lighthouse', [desk('a', 'Run the first release.', 4)]),
      home('Year Book', [desk('b', '', 2)]),
      built('lighthouse-repo', [
        desk('c', 'Repair the import of the sample file.', 41, { parentPaneKey: 'p', updatedAt: NOW - 24 * MIN }),
        desk('d', '[Build] Add the print layout.', 6, { parentPaneKey: 'p' }),
      ]),
      built('year-book', [desk('e', '', 0, { parentPaneKey: 'p', stateStartedAt: undefined, updatedAt: undefined })]),
      worktree([desk('f', 'Check the plan for the map page.', 9)], { repo: 'year-book', bot: 'Checker' }),
      worktree([desk('g', 'Put the new page on the test server.', 3)], { bot: 'Shipper' }),
    ],
    items: [item({ title: 'Choose the title of the first page.', chat: { id: 'a' } })],
    ps: { hostScope: { omittedHostIds: ['runtime:one'], omittedHostSelectors: [{ hostId: 'runtime:one', selector: '--environment Far desk' }] } },
    progress: {
      Lighthouse: JSON.stringify({ goal: 'First release', unit: 'tasks', done: 9, total: 20, updatedAt: at(2) }),
      'Year Book': JSON.stringify({ state: 'Almost complete', updatedAt: at(27) }),
    },
  });
  return buildModel(input, input.config, NOW);
}

export function document({ html, css }) {
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
    + `<title>Office panel preview</title><style>${css}</style><body>${html}</body></html>`;
}

const [, , out] = process.argv;
if (out) {
  // One block is open.
  const page = render(previewModel());
  writeFileSync(out, document({ ...page, html: page.html.replace(/<details data-key="(Build)"/g, '$& open') }));
}
