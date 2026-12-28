// A real collector with fake orca replies, a fake config file and a clock that the test moves.
import { createCollector } from '../../src/collect.js';
import { NOW, CONFIG, psReply, botsReply, itemsReply, agent, worktree, item } from './make.js';

export const PS = 'orca worktree ps --limit 2000 --json';
export const BOTS = 'orca bot list --json';
export const ITEMS = (bot) => `orca bot item list --bot ${bot} --status needs-you,in-progress --limit 100 --json`;
export const plain = (text) => text.replace(/<span class="was">[^<]*<\/span>/g, '').replace(/<\/?bdi>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
export const flush = () => new Promise((ok) => setTimeout(ok, 20));

export function rig(replies = {}) {
  const calls = [];
  const clock = { at: NOW };
  const all = { [PS]: psReply([worktree([agent()])]), [BOTS]: botsReply(), [ITEMS('Keeper')]: itemsReply([item()]), ...replies };
  const run = async (argv, opts) => {
    calls.push({ argv, opts });
    let reply = all[argv.join(' ')];
    if (typeof reply === 'function') reply = await reply();
    if (reply instanceof Error) throw reply;
    return typeof reply === 'string' ? reply : JSON.stringify(reply);
  };
  const readText = async (path) => (path.endsWith('config.json') ? JSON.stringify(CONFIG) : Promise.reject(Object.assign(new Error('missing'), { code: 'ENOENT' })));
  const collector = createCollector({ run, readText, now: () => clock.at, home: '/home/x' });
  const cycle = async () => { await collector.read(); await collector.settled(); return collector.read(); };
  return { collector, calls, clock, all, cycle, lines: () => calls.map((c) => c.argv.join(' ')) };
}
