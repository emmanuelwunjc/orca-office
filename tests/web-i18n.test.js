import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildModel } from '../src/model.js';
import { page } from '../src/web/page.js';
import { LANG_KEY } from '../src/web/i18n-dict.mjs';
import { applyShell, normalizeLang, readLang, writeLang } from '../src/web/i18n.mjs';
import { NOW, MIN, CONFIG, PAIRED_BOT, agent, worktree, item, raw } from './fixtures/make.js';

const model = (input) => buildModel(input, input.config, NOW);
const zh = (input) => page.fragment(model(input), 'zh');
const plain = (text) => text.replace(/<span class="was">[^<]*<\/span>/g, '').replace(/<\/?bdi>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const home = (over, bot = 'Keeper') => worktree([agent({ orcaSessionId: `home-${bot}`, paneKey: `pane-${bot}`, ...over })], { repo: 'home', bot, botHome: true });
const card = (text, key) => plain(text.split('data-from="details">')[1].split('<div data-from="rooms">')[0].split(/(?=<div class="card )/).find((part) => part.includes(`data-key="${key}"`)));
const never = { lastGoodAt: null, failed: true, data: null };

// Expected Simplified Chinese UI strings as Unicode escapes (keeps test source ASCII).
const ZH = {
  office: '\u529e\u516c\u5ba4',
  toggle: '\u7b80\u4f53\u4e2d\u6587',
  rooms: '\u623f\u95f4',
  projects: '\u9879\u76ee',
  waits: '\u7b49\u5f85\u4e2d',
  quiet: '\u9759\u9ed8',
  unknown: '\u672a\u77e5',
  works: '\u5de5\u4f5c\u4e2d',
  chatDone: '\u5bf9\u8bdd\u7ed3\u675f',
  leads: '\u8d1f\u8d23\u4eba',
  leadsJob: '\u7ba1\u7406\u9879\u76ee',
  build: '\u5f00\u53d1',
  buildJob: '\u7f16\u5199\u4ee3\u7801',
  review: '\u5ba1\u67e5',
  notSure: '\u672a\u5206\u7c7b',
  teamRoom: '\u56e2\u961f\u623f\u95f4',
  closed: '\u5df2\u5173\u95ed',
  quietCorner: '\u4f11\u606f\u89d2',
  onThisComputer: '\u5728\u672c\u673a',
  onUnknownHost: '\u5728\u672a\u77e5\u7535\u8111',
  coffeeCorner: '\u5496\u5561\u89d2',
  coffeeFour: '\u8fc7\u53bb\u4e00\u5c0f\u65f6\u5b8c\u6210 4 \u9879',
  moreOne: '\u53e6\u6709 1 \u9879',
  day: '\u767d\u5929',
  night: '\u591c\u665a',
  fiveAgents: '5 \u4e2a\u4ee3\u7406\u3002',
  oneLocalAgent: '1 \u4e2a\u4ee3\u7406\uff08\u672c\u673a\uff09\u3002',
  dataFrom: '\u6570\u636e\u65f6\u95f4 ',
  waitsTwo: '\u7b49\u5f85\u4f60\u5904\u7406\uff082\uff09',
  waitsZeroMore: '\u7b49\u5f85\u4f60\u5904\u7406\uff080 \u6216\u66f4\u591a\uff09',
  asked12: '\u63d0\u95ee 12 \u5206\u949f',
  waits5: '\u7b49\u5f85\u4e2d 5 \u5206\u949f',
  oldTag: '\uff08\u65e7\u6570\u636e\uff09',
  close: '\u5173\u95ed',
  startWordReason: '\u6807\u9898\u524d\u7f00\u5173\u952e\u8bcd',
  botHomeReason: '\u673a\u5668\u4eba\u4e3b\u5bf9\u8bdd',
  noMatchReason: '\u672a\u5339\u914d',
  botCfgReason: '\u914d\u7f6e\u4e2d\u7684\u673a\u5668\u4eba',
  jobFrom: '\u4efb\u52a1\u6765\u81ea ',
  fromHomeChat: '\uff08\u6765\u81ea\u5176\u4e3b\u5bf9\u8bdd\uff09',
  agentsNow4: '\u5f53\u524d\u4ee3\u7406\u6570\uff1a4',
  openItems1: '\u5f85\u4f60\u5904\u7406\u6216\u8fdb\u884c\u4e2d\uff1a1',
  lastRequest: '\u6700\u8fd1\u4e00\u6b21\u8bf7\u6c42',
  inWork1h5m: '\u5df2\u5de5\u4f5c 1 \u5c0f\u65f6 5 \u5206\u949f',
  inWork1d: '\u5df2\u5de5\u4f5c 1 \u5929',
  lastStep: '\u4e0a\u4e00\u6b65\u64cd\u4f5c\uff1aEdit',
  lastReport2m: '\u4e0a\u6b21\u6c47\u62a5\uff1a2 \u5206\u949f\u524d',
  lastWords: '\u6700\u540e\u56de\u590d\uff1aThe map has a new layer.',
  noOpenWork: '\u6682\u65e0\u5f85\u529e\u5de5\u4f5c',
  workNotKnown: '\u5de5\u4f5c\u672a\u77e5',
  aComputerNotRead: '\u67d0\u53f0\u7535\u8111 \u672a\u8bfb\u53d6',
  itemsKeeperNotRead: '\u4efb\u52a1\u9879:Keeper\uff1a\u672a\u8bfb\u53d6',
  itemsUnknownNotRead: '\u4efb\u52a1\u9879:\u672a\u77e5\u7535\u8111:Ghost\uff1a\u672a\u8bfb\u53d6',
  errRead: '\u65e0\u6cd5\u8bfb\u53d6\u914d\u7f6e\u6587\u4ef6\u3002',
  errValid: '\u914d\u7f6e\u6587\u4ef6\u683c\u5f0f\u65e0\u6548\u3002',
  chatFinished: '\u5bf9\u8bdd\u5df2\u7ed3\u675f',
  colon: '\uff1a',
  comma: '\uff0c',
  period: '\u3002',
};

test('normalizeLang maps Chinese tags to zh and everything else to en', () => {
  for (const v of ['zh', 'ZH', 'zh-CN', 'zh-cn', 'zh-Hans', ' zh-CN ']) assert.equal(normalizeLang(v), 'zh', String(v));
  for (const v of ['en', 'EN', 'en-US', 'fr', '', 'zh-invalid', null, undefined, 42, {}]) assert.equal(normalizeLang(v), 'en', String(v));
});

test('readLang and writeLang use orca-office-lang and tolerate missing or throwing storage', () => {
  assert.equal(LANG_KEY, 'orca-office-lang');
  const map = new Map();
  const store = { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)) };
  assert.equal(readLang(store), 'en');
  assert.equal(writeLang('zh', store), true);
  assert.equal(map.get('orca-office-lang'), 'zh');
  assert.equal(readLang(store), 'zh');
  map.set('orca-office-lang', 'bogus');
  assert.equal(readLang(store), 'en');
  assert.equal(readLang(null), 'en');
  assert.equal(readLang(undefined), 'en');
  assert.equal(writeLang('zh', null), false);
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('quota'); } };
  assert.equal(readLang(broken), 'en');
  assert.equal(writeLang('zh', broken), false);
});

test('applyShell updates html lang, title, heading, toggle button, sr heading and projects label', () => {
  const attrs = () => {
    const map = new Map();
    return {
      textContent: '',
      setAttribute: (k, v) => map.set(k, String(v)),
      getAttribute: (k) => (map.has(k) ? map.get(k) : null),
      hasAttribute: (k) => map.has(k),
    };
  };
  const h1 = attrs();
  const btn = attrs();
  const rooms = attrs();
  const projects = attrs();
  const doc = {
    documentElement: { lang: 'en' },
    title: 'Office',
    getElementById: (id) => (id === 'lang-toggle' ? btn : null),
    querySelector: (sel) => ({ 'header h1': h1, '.floor > h2.sr': rooms, '[data-part="projects"]': projects }[sel] ?? null),
  };

  applyShell(doc, 'zh');
  assert.equal(doc.documentElement.lang, 'zh-CN');
  assert.equal(doc.title, ZH.office);
  assert.equal(h1.textContent, ZH.office);
  assert.equal(btn.textContent, 'English');
  assert.equal(btn.getAttribute('lang'), 'en');
  assert.equal(btn.hasAttribute('aria-label'), false);
  assert.equal(btn.hasAttribute('aria-pressed'), false);
  assert.equal(rooms.textContent, ZH.rooms);
  assert.equal(projects.getAttribute('aria-label'), ZH.projects);

  applyShell(doc, 'en');
  assert.equal(doc.documentElement.lang, 'en');
  assert.equal(doc.title, 'Office');
  assert.equal(h1.textContent, 'Office');
  assert.equal(btn.textContent, ZH.toggle);
  assert.equal(btn.getAttribute('lang'), 'zh-CN');
  assert.equal(rooms.textContent, 'Rooms');
  assert.equal(projects.getAttribute('aria-label'), 'Projects');
});

test('page shell, static exports, and CSS meet toggle accessibility and light-mode rules', () => {
  assert.ok(page.shell.includes(`<header><h1>Office</h1><div data-part="head"></div><button type="button" id="lang-toggle" class="lang-toggle" lang="zh-CN">${ZH.toggle}</button></header>`));
  const btnTag = page.shell.match(/<button[^>]*id="lang-toggle"[^>]*>/)[0];
  assert.doesNotMatch(btnTag, /aria-label=|aria-pressed=/);
  assert.equal(typeof page.i18n, 'string');
  assert.equal(typeof page.i18nDict, 'string');
  assert.ok(page.i18n.length > 0 && page.i18nDict.length > 0);
  const css = readFileSync(new URL('../src/web/style.css', import.meta.url), 'utf8');
  assert.match(css, /--font-body:[^;]*PingFang SC[^;]*,\s*sans-serif;/);
  assert.match(css, /\.lang-toggle\s*\{/);
  assert.doesNotMatch(css, /prefers-color-scheme|transition|animation|(?<![-\w])(width|height):\s*\d+px/);
});

test('fragment in zh localizes header, rooms, badges, corners, projects, window, and detail cards', () => {
  const work = worktree([
    agent({ orcaSessionId: 'w1', parentPaneKey: 'pane-Keeper', taskTitle: '[Build] Add chart', stateStartedAt: NOW - 65 * MIN }),
    agent({ orcaSessionId: 'w2', taskTitle: '[QA] Wait here', state: 'waiting', stateStartedAt: NOW - 5 * MIN }),
    agent({ orcaSessionId: 'w3', taskTitle: 'Plain task', updatedAt: NOW - 30 * MIN, stateStartedAt: NOW - 1500 * MIN }),
    agent({ orcaSessionId: 'w4', taskTitle: '[Zebra] Custom dept work', state: 'working' }),
    agent({ orcaSessionId: 'd1', taskTitle: '[Build] Done one', state: 'done', stateStartedAt: NOW - 10 * MIN }),
    agent({ orcaSessionId: 'd2', taskTitle: '[Build] Done two', state: 'done', stateStartedAt: NOW - 12 * MIN }),
    agent({ orcaSessionId: 'd3', taskTitle: '[Build] Done three', state: 'done', stateStartedAt: NOW - 14 * MIN }),
    agent({ orcaSessionId: 'd4', taskTitle: '[Build] Done four', state: 'done', stateStartedAt: NOW - 16 * MIN }),
  ], { bot: 'Keeper' });
  const input = raw({
    config: { ...CONFIG, departments: [...CONFIG.departments, 'Zebra'], progress: ['Lighthouse', 'Year Book'] },
    worktrees: [
      home({ state: 'working', taskTitle: '', botLatestRequest: { text: 'Check release' } }, 'Keeper'),
      home({ state: 'done' }, 'Baker'),
      work,
    ],
    bots: ['Keeper', 'Baker', 'Miller', PAIRED_BOT],
    items: [item({ uid: 'i1', title: 'Approve plan', updatedAt: NOW - 12 * MIN })],
    progress: {
      Lighthouse: JSON.stringify({ done: 9, total: 20, unit: 'tasks', updatedAt: new Date(NOW).toISOString() }),
      'Year Book': JSON.stringify({ state: 'Almost complete', updatedAt: new Date(NOW - 3 * 86400000).toISOString() }),
    },
  });
  const html = zh(input);
  const text = plain(html);

  assert.ok(text.includes(ZH.fiveAgents), text);
  assert.ok(text.includes(`\u25a0 2 ${ZH.waits} \u25b2 1 ${ZH.quiet} \u25cb 0 ${ZH.unknown} \u25cf 3 ${ZH.works}`), text);
  assert.match(text, new RegExp(`${ZH.dataFrom}\\d\\d:\\d\\d${ZH.period}`));
  assert.ok(text.includes(ZH.waitsTwo), text);
  assert.ok(text.includes(ZH.asked12), text);
  assert.ok(text.includes(ZH.waits5), text);
  assert.ok(text.includes('Lighthouse 9 / 20 tasks'), text);
  assert.ok(text.includes(`Year Book Almost complete${ZH.oldTag}`), text);
  assert.ok(html.includes(`aria-label="Lighthouse${ZH.colon}9 / 20"`));
  assert.ok(html.includes('data-key="room:Leads:0"'));
  assert.ok(html.includes('data-key="room:Build:1"'));
  assert.ok(html.includes('data-key="room:Zebra:6"'));
  assert.ok(text.includes(`${ZH.leads} ${ZH.leadsJob}`));
  assert.ok(text.includes(`${ZH.build} ${ZH.buildJob}`));
  assert.ok(text.includes(`Zebra ${ZH.teamRoom}`));
  assert.ok(text.includes(`${ZH.review} ${ZH.closed}`));
  assert.ok(html.includes(`<span class="now">${ZH.closed}</span><span class="was">${ZH.unknown}</span>`));
  assert.ok(html.includes(`aria-label="${ZH.quietCorner}"`));
  assert.ok(html.includes(`aria-label="${ZH.coffeeCorner}"`));
  assert.ok(text.includes(`${ZH.coffeeCorner} ${ZH.coffeeFour}`));
  assert.ok(text.includes(ZH.moreOne));

  const w1Card = card(html, 'w1');
  assert.ok(w1Card.includes(ZH.close));
  assert.ok(w1Card.includes(`${ZH.build}${ZH.comma}${ZH.startWordReason}`));
  assert.ok(w1Card.includes(`${ZH.jobFrom}Keeper${ZH.fromHomeChat}`));
  assert.ok(html.includes(`<bdi>Keeper</bdi>${ZH.fromHomeChat}`), 'home-chat suffix sits outside <bdi>');
  assert.ok(w1Card.includes(ZH.inWork1h5m));
  assert.ok(w1Card.includes(ZH.lastStep));
  assert.ok(w1Card.includes(ZH.lastReport2m));
  assert.ok(w1Card.includes(ZH.lastWords));

  const leadCard = card(html, 'home-Keeper');
  assert.ok(leadCard.includes(`${ZH.leads}${ZH.comma}${ZH.botHomeReason}`));
  assert.ok(leadCard.includes(ZH.agentsNow4));
  assert.ok(leadCard.includes(ZH.openItems1));
  assert.ok(leadCard.includes(ZH.lastRequest));

  const w3Card = card(html, 'w3');
  assert.ok(w3Card.includes(`${ZH.notSure}${ZH.comma}${ZH.noMatchReason}`) || w3Card.includes(`${ZH.notSure}${ZH.comma}${ZH.botCfgReason}`));
  assert.ok(w3Card.includes(ZH.inWork1d));

  const at = (hour) => page.fragment({ ...model(raw({ worktrees: [work] })), readAt: new Date(2026, 0, 15, hour, 0).getTime() }, 'zh');
  assert.ok(at(10).includes(`aria-label="${ZH.day}"`));
  assert.ok(at(22).includes(`aria-label="${ZH.night}"`));
});

test('waiting band and detail card localize desk.from none/unknown while keeping live "No open work" untranslated', () => {
  const input = raw({
    worktrees: [
      home({ state: 'waiting', taskTitle: '', stateStartedAt: NOW - 5 * MIN }, 'Keeper'),
      home({ state: 'waiting', taskTitle: '', stateStartedAt: NOW - 5 * MIN }, 'Stranger'),
      home({ state: 'waiting', taskTitle: 'No open work', stateStartedAt: NOW - 5 * MIN }, 'Baker'),
    ],
    bots: ['Keeper', 'Baker'],
  });
  const html = zh(input);
  const waitsHtml = html.split('data-from="waits">')[1].split('</ul>')[0];

  const rowOf = (key) => waitsHtml.match(new RegExp(`<li class="wait" data-key="${key}">.*?</li>`))[0];
  assert.ok(rowOf('agent:home-Keeper').includes(ZH.noOpenWork));
  assert.ok(rowOf('agent:home-Stranger').includes(ZH.workNotKnown));
  assert.ok(rowOf('agent:home-Baker').includes('<bdi>No open work</bdi>'));
  assert.equal(rowOf('agent:home-Keeper').includes('<bdi>No open work</bdi>'), false);
  assert.ok(card(html, 'home-Keeper').includes(ZH.noOpenWork));
  assert.ok(card(html, 'home-Stranger').includes(ZH.workNotKnown));
  assert.ok(html.includes('<p data-key="task"><bdi>No open work</bdi></p>'));
});

test('fragment in zh localizes source warnings, name not known sentinel, config errors, and partial-read labels', () => {
  const ps = { hostScope: { hostIds: ['local'], omittedHostIds: ['h1'], omittedHostSelectors: [{ hostId: 'h1', selector: 'bad' }] } };
  const input = raw({
    worktrees: [home({ state: 'done' }, 'Keeper'), home({}, 'Baker'), home({ state: 'done' }, 'Miller')],
    bots: ['Keeper', 'Baker', 'Miller', { name: 'Ghost', server: { name: '' } }],
    ps,
    hostItems: { 'name not known': { Ghost: never } },
  });
  input.items.Keeper = never;
  const html = zh(input);
  const text = plain(html);

  assert.ok(text.includes(ZH.aComputerNotRead), text);
  assert.ok(text.includes(ZH.itemsKeeperNotRead), text);
  assert.ok(text.includes(ZH.itemsUnknownNotRead), text);
  assert.ok(text.includes(ZH.waitsZeroMore), text);
  assert.ok(text.includes(ZH.oneLocalAgent), text);
  assert.ok(text.includes(`Miller ${ZH.onThisComputer}`), text);
  assert.doesNotMatch(text, /name not known/);

  const quietUnnamed = raw({
    worktrees: [home({ state: 'done' }, 'Keeper')],
    bots: ['Keeper', { name: 'Ghost', server: { name: '' } }],
    hostItems: { 'name not known': { Ghost: [] } },
  });
  const quietHtml = zh(quietUnnamed);
  assert.ok(plain(quietHtml).includes(`Ghost ${ZH.onUnknownHost}`));
  assert.doesNotMatch(plain(quietHtml), /name not known/);

  assert.ok(plain(zh(raw({ config: { error: 'The config file cannot be read.' } }))).includes(ZH.errRead));
  assert.ok(plain(zh(raw({ config: { error: 'The config file is not valid.' } }))).includes(ZH.errValid));

  const doneDesk = zh(raw({ worktrees: [home({ state: 'done', updatedAt: undefined, stateStartedAt: undefined })], items: [item()] }));
  assert.ok(card(doneDesk, 'home-Keeper').includes(ZH.chatDone));
  assert.ok(card(doneDesk, 'home-Keeper').includes(ZH.chatFinished));
});

test('home-chat suffix is stripped only at the end of jobFrom', () => {
  const weirdBot = 'A, from its home chat bot';
  const input = raw({
    worktrees: [worktree([agent({ orcaSessionId: 'w', taskTitle: '[Build] Work' })], { bot: weirdBot })],
  });
  const html = zh(input);
  assert.ok(html.includes(`<bdi>${weirdBot}</bdi>`));
  assert.equal(card(html, 'w').includes(ZH.fromHomeChat), false);
});

test('outside text in zh stays escaped and inside <bdi>', () => {
  const evil = '<script>x</script>';
  const input = raw({
    config: { ...CONFIG, projects: { 'lighthouse-repo': evil }, bots: { Checker: evil }, departments: [evil], progress: [evil] },
    worktrees: [worktree([agent({ taskTitle: evil, orcaSessionId: '"><x', toolName: evil, lastAssistantMessage: evil })], { bot: 'Checker' })],
    items: [item({ title: evil })],
    ps: { hostScope: { omittedHostIds: ['id'], omittedHostSelectors: [{ hostId: 'id', selector: evil }] } },
    progress: { [evil]: JSON.stringify({ state: evil, goal: evil, updatedAt: new Date(NOW).toISOString() }) },
  });
  const text = zh(input);
  assert.doesNotMatch(text, /<script|<x|\son\w+=|style=/i);
  assert.ok(text.includes('<bdi>&lt;script&gt;x&lt;/script&gt;</bdi>'));
  assert.equal(text.replace(/<bdi>.*?<\/bdi>/g, '').replace(/="[^"]*"/g, '').includes('&lt;script'), false, 'each external value sits inside <bdi>');
});
