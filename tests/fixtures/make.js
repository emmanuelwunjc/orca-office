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
// A bot is a name, or a full entry such as PAIRED_BOT.
export const botsReply = (names = ['Keeper'], unreachable = []) => ({
  ok: true, result: { bots: names.map((bot) => (typeof bot === 'string' ? { name: bot } : bot)), unreachable },
});
// A second computer that the agent read left out, and a bot of that computer.
export const OTHER = 'office-pc';
export const NOT_READ = { hostScope: { hostIds: ['local'], omittedHostIds: ['host-2'], omittedHostSelectors: [{ hostId: 'host-2', selector: `--environment ${OTHER}` }] } };
export const PAIRED_BOT = { name: 'Porter', server: { name: OTHER, on: OTHER } };
export const itemsReply = (items = [], nextCursor) => ({ ok: true, result: { items, nextCursor } });

const source = (data, over = {}) => ({ lastGoodAt: NOW, failed: false, data, ...over });
export const raw = ({ worktrees = [], items = [], ps = {}, progress = {}, config = CONFIG, bots = ['Keeper'] } = {}) => ({
  config,
  agents: source(psReply(worktrees, ps).result),
  bots: source(botsReply(bots).result),
  // All items are of the first bot.
  items: Object.fromEntries(bots.map((bot, at) => [bot.name ?? bot, source(at === 0 ? items : [])])),
  progress,
});
