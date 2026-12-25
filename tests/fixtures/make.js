// Invented data only. No real bot, project, person or ticket name.
export const NOW = 1768485900000;
export const MIN = 60000;
export const CONFIG = {
  quiet_minutes: 20,
  departments: ['Leads', 'Build', 'Review', 'QA', 'Security', 'Release'],
  bots: { Checker: 'Review', Shipper: 'Release' },
  titleWords: { review: 'Review', security: 'Security' },
  projects: { 'lighthouse-repo': 'Lighthouse' },
  progress: ['Lighthouse', 'Year Book'],
};

export const agent = (over = {}) => ({
  orcaSessionId: 'session-1', paneKey: 'pane-1', parentPaneKey: '', state: 'working',
  taskTitle: 'Add the print layout.', conversationName: 'Print work',
  stateStartedAt: NOW - 41 * MIN, updatedAt: NOW - 2 * MIN,
  toolName: 'Edit', lastAssistantMessage: 'The map has a new layer.\nNext: the legend.', ...over,
});
export const worktree = (agents, over = {}) => ({ repo: 'lighthouse-repo', hostId: 'local', agents, ...over });
export const item = (over = {}) => ({
  uid: 'abc', title: 'Title of the page', status: 'needs_you', question: null,
  chat: { id: 'session-9' }, updatedAt: NOW - 12 * MIN, snoozedUntil: null, ...over,
});

export const psReply = (worktrees, over = {}) => ({
  ok: true, result: { worktrees, truncated: false, hostScope: { hostIds: ['local'], omittedHostIds: [] }, ...over },
});
export const botsReply = (names = ['Keeper'], unreachable = []) => ({
  ok: true, result: { bots: names.map((name) => ({ name })), unreachable },
});
export const itemsReply = (items = [], nextCursor) => ({ ok: true, result: { items, nextCursor } });

const source = (data, over = {}) => ({ lastGoodAt: NOW, failed: false, data, ...over });
export const raw = ({ worktrees = [], items = [], ps = {}, progress = {}, config = CONFIG, bots = ['Keeper'] } = {}) => ({
  config,
  agents: source(psReply(worktrees, ps).result),
  bots: source(botsReply(bots).result),
  // All items are of the first bot.
  items: Object.fromEntries(bots.map((name, at) => [name, source(at === 0 ? items : [])])),
  progress,
});
