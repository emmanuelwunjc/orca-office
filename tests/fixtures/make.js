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
// A second computer that answers: same hostId as this computer, as Orca gives it.
export const OTHER_WORKTREES = [
  worktree([agent({ orcaSessionId: 'home-Porter', paneKey: 'pane-Porter', taskTitle: 'Plan the harbor' })], { repo: 'home', bot: 'Porter', botHome: true }),
  worktree([agent({ orcaSessionId: 'far-1', paneKey: 'pane-far-1', parentPaneKey: 'pane-Porter', taskTitle: '[Build] Paint the shed' })], { repo: 'harbor-repo', bot: 'Porter' }),
];
export const OTHER_PS = psReply(OTHER_WORKTREES);
export const itemsReply = (items = [], nextCursor) => ({ ok: true, result: { items, nextCursor } });

const source = (data, over = {}) => ({ lastGoodAt: NOW, failed: false, data, ...over });
const asSource = (value) => (value && typeof value === 'object' && 'lastGoodAt' in value ? value : source(Array.isArray(value) ? psReply(value).result : value));
export const raw = ({ worktrees = [], items = [], ps = {}, progress = {}, config = CONFIG, bots = ['Keeper'], hosts = {}, hostItems = {} } = {}) => {
  const localItems = {};
  const remoteItems = {};
  for (const [at, bot] of bots.entries()) {
    const data = at === 0 ? items : [];
    if (bot?.server?.name) {
      remoteItems[bot.server.name] ??= {};
      remoteItems[bot.server.name][bot.name] = source(data);
    } else {
      localItems[bot.name ?? bot] = source(data);
    }
  }
  for (const [host, map] of Object.entries(hostItems)) {
    remoteItems[host] ??= {};
    for (const [name, value] of Object.entries(map)) {
      remoteItems[host][name] = value && typeof value === 'object' && 'lastGoodAt' in value ? value : source(value);
    }
  }
  return {
    config,
    agents: source(psReply(worktrees, ps).result),
    bots: source(botsReply(bots).result),
    items: localItems,
    hosts: Object.fromEntries(Object.entries(hosts).map(([host, value]) => [host, asSource(value)])),
    hostItems: remoteItems,
    progress,
  };
};
