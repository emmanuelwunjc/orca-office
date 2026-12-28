// The "Waits" count of the header, and a department list that is not valid.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCollector } from '../src/collect.js';
import { buildModel } from '../src/model.js';
import { page } from '../src/web/page.js';
import { PS, BOTS, ITEMS } from './fixtures/rig.js';
import { NOW, CONFIG, agent, worktree, item, raw, psReply, botsReply, itemsReply } from './fixtures/make.js';

const waiter = (orcaSessionId, ms) => agent({ orcaSessionId, state: 'waiting', stateStartedAt: NOW - ms });
// The count in the header, and the number of rows in the waiting band.
const counts = (agents, items = []) => {
  const input = raw({ worktrees: [worktree(agents)], items });
  const html = page.fragment(buildModel(input, input.config, NOW));
  const [, header] = /(\d+) Waits</.exec(html);
  return [Number(header), html.split('<li class="wait"').length - 1];
};

test('an item with no desk counts in the header', () => {
  assert.deepEqual(counts([agent()], [item()]), [1, 1]);
});

test('an agent that waits for 60 s or less counts in the header, not yet in the band', () => {
  assert.deepEqual(counts([waiter('a', 60000)]), [1, 0]);
  assert.deepEqual(counts([waiter('a', 60000), waiter('b', 60001)], [item()]), [3, 2]);
});

test('an agent and its item count one time', () => {
  for (const ms of [1000, 60000, 60001]) {
    assert.deepEqual(counts([waiter('a', ms)], [item({ chat: { id: 'a' } })]), [1, 1], `${ms}`);
  }
});

test('a session that is in the read two times counts one time', () => {
  assert.deepEqual(counts([waiter('a', 1000), waiter('a', 1000)]), [1, 0]);
  assert.deepEqual(counts([waiter('a', 60001), waiter('a', 60001)]), [1, 1]);
});

test('departments that are null, an object or a list make no room', async () => {
  const replies = {
    [PS]: psReply([worktree([agent()], { repo: 'home', bot: 'Keeper', botHome: true })]),
    [BOTS]: botsReply(),
    [ITEMS('Keeper')]: itemsReply(),
  };
  for (const departments of [[null], [{}], [[]], null, {}]) {
    const collector = createCollector({
      run: async (argv) => JSON.stringify(replies[argv.join(' ')]),
      readText: async () => JSON.stringify({ ...CONFIG, departments }),
      now: () => NOW,
      home: '/home/x',
    });
    await collector.read();
    await collector.settled();
    const input = await collector.read();
    const model = buildModel(input, input.config, NOW);
    const label = JSON.stringify(departments);
    assert.equal(model.error, 'The config file is not valid.', label);
    assert.deepEqual([model.rooms, model.departments.map((d) => d.name)], [[], ['Leads']], label);
    assert.match(page.fragment(model), /data-key="room:Leads:0"/, label);
  }
});
