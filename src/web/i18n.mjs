// Pure localization helpers shared by the web server and the browser. Zero Node-only imports.
import { DICT, LANG_KEY } from './i18n-dict.mjs';

const HOME_CHAT_SUFFIX = ', from its home chat';
const UNKNOWN_HOST = 'name not known';

export function normalizeLang(value) {
  if (typeof value !== 'string') return 'en';
  const code = value.trim().toLowerCase();
  return code === 'zh' || code === 'zh-cn' || code === 'zh-hans' ? 'zh' : 'en';
}

export const textOf = (lang) => DICT[normalizeLang(lang)];

export function readLang(storage) {
  try {
    const store = storage === undefined ? globalThis.localStorage : storage;
    return normalizeLang(store?.getItem?.(LANG_KEY));
  } catch {
    return 'en';
  }
}

export function writeLang(lang, storage) {
  const code = normalizeLang(lang);
  try {
    const store = storage === undefined ? globalThis.localStorage : storage;
    if (!store?.setItem) return false;
    store.setItem(LANG_KEY, code);
    return true;
  } catch {
    return false;
  }
}

export function applyShell(doc, lang) {
  const code = normalizeLang(lang);
  const t = DICT[code];
  if (doc.documentElement) doc.documentElement.lang = t.htmlLang;
  doc.title = t.title;
  const h1 = doc.querySelector?.('header h1');
  if (h1) h1.textContent = t.heading;
  const btn = doc.getElementById?.('lang-toggle');
  if (btn) {
    btn.textContent = t.toggleText;
    btn.setAttribute('lang', t.toggleLang);
  }
  const rooms = doc.querySelector?.('.floor > h2.sr');
  if (rooms) rooms.textContent = t.roomsHeading;
  const projects = doc.querySelector?.('[data-part="projects"]');
  if (projects) projects.setAttribute('aria-label', t.projectsLabel);
  return code;
}

const own = (map, key) => {
  const k = String(key).toLowerCase();
  return Object.hasOwn(map, k) ? map[k] : null;
};

export const stateLabel = (status, lang = 'en') => textOf(lang).state[status];
export const deptName = (name, lang = 'en') => own(textOf(lang).departments, name) ?? name;
export const roomJob = (name, lang = 'en') => own(textOf(lang).jobs, name) ?? textOf(lang).teamRoom;

export function homeFallback(from, lang = 'en', done = false) {
  const t = textOf(lang);
  if (from === 'none') return t.noOpenWork;
  if (from === 'unknown') return done ? t.itemsNotCurrent : t.workNotKnown;
  return null;
}

export function duration(min, lang = 'en') {
  const code = normalizeLang(lang);
  if (code === 'zh') {
    const t = DICT.zh;
    if (min < 60) return `${min}${t.minUnit}`;
    if (min < 1440) return `${Math.floor(min / 60)}${t.hourUnit}${min % 60}${t.minUnit}`;
    return `${Math.floor(min / 1440)}${t.dayDurUnit}`;
  }
  return min < 60 ? `${min} min` : min < 1440 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${Math.floor(min / 1440)} d`;
}

export const whereSuffix = (partial, lang = 'en') => (partial ? textOf(lang).wherePartial : '');

export function agentCount(n, partial, lang = 'en') {
  const code = normalizeLang(lang);
  const t = DICT[code];
  const where = whereSuffix(partial, code);
  if (code === 'zh') return `${n}${t.agentUnit}${where}${t.period}`;
  return `${n} agent${n === 1 ? '' : 's'}${where}.`;
}

export function crewCount(n, partial, lang = 'en') {
  const code = normalizeLang(lang);
  const t = DICT[code];
  const where = whereSuffix(partial, code);
  if (code === 'zh') return `${t.comma}${n}${t.agentUnit}${where}`;
  return `, ${n} agent${n === 1 ? '' : 's'}${where}`;
}

export const agentsNowRow = (n, partial, lang = 'en') => `${textOf(lang).agentsNow}${n}${whereSuffix(partial, lang)}`;
export const waitHeading = (count, complete, lang = 'en') => {
  const t = textOf(lang);
  // A complete list carries the words hidden. style.css shows them when the page is old.
  const more = complete ? `<span class="was">${t.orMore}</span>` : t.orMore;
  return `${t.waitsHeading}${t.openParen}${count}${more}${t.closeParen}`;
};

export function waitMeta(isItem, mins, lang = 'en') {
  const t = textOf(lang);
  const label = isItem ? t.asked : t.waits;
  return mins === null ? label : `${label} ${duration(mins, lang)}`;
}

export const progressCount = (done, total, unitHtml, lang = 'en') => `${done}${textOf(lang).ofWord}${total}${unitHtml ? ` ${unitHtml}` : ''}`;
export const progressAria = (name, done, total, lang = 'en') => `${name}${textOf(lang).colon}${done}${textOf(lang).ofWord}${total}`;
export const cardLabel = (task, project, lang = 'en') => {
  const t = textOf(lang);
  // One period goes. An ellipsis, ".." and a task that is only a period stay.
  const end = task.replace(/(?<=[^.\u3002])[.\u3002]$/, '');
  return `${t.deskDetails}${end}${t.comma}${project ?? t.projectNotKnown}`;
};

// A screen reader needs one name for each card. `used` holds the names that are taken.
export function uniqueLabel(label, used, lang = 'en') {
  const t = textOf(lang);
  let name = label;
  for (let n = 2; used.has(name); n += 1) name = `${label}${t.openParen}${n}${t.closeParen}`;
  used.add(name);
  return name;
}

export const reasonText = (reason, lang = 'en') => (Object.hasOwn(textOf(lang).reasons, reason) ? textOf(lang).reasons[reason] : reason);

export function splitJobFrom(jobFrom) {
  if (jobFrom.endsWith(HOME_CHAT_SUFFIX)) {
    return { bot: jobFrom.slice(0, -HOME_CHAT_SUFFIX.length), fromHome: true };
  }
  return { bot: jobFrom, fromHome: false };
}

export const jobFromHtml = (botHtml, fromHome, lang = 'en') => {
  const t = textOf(lang);
  return `${t.jobFrom}${botHtml}${fromHome ? t.fromHomeChat : ''}`;
};

export function inWorkText(done, minutes, lang = 'en') {
  const t = textOf(lang);
  if (done) return t.chatFinished;
  if (minutes === null) return t.inWorkUnknown;
  return `${t.inWorkPrefix}${duration(minutes, lang)}`;
}

export const moreInProgress = (n, lang = 'en') => `${textOf(lang).moreInProgressPrefix}${n}${textOf(lang).moreInProgressSuffix}`;
export const lastReportText = (minutes, lang = 'en') => `${textOf(lang).lastReportPrefix}${duration(minutes, lang)}${textOf(lang).lastReportSuffix}`;
export const coffeeSubtitle = (count, where, lang = 'en') => `${textOf(lang).coffeeDonePrefix}${count}${textOf(lang).coffeeDoneSuffix}${where}`;
export const coffeeMore = (n, lang = 'en') => `${textOf(lang).morePrefix}${n}${textOf(lang).moreSuffix}`;
export const windowLabel = (day, lang = 'en') => (day ? textOf(lang).day : textOf(lang).night);

export function onHostHtml(host, bdiFn, lang = 'en') {
  const code = normalizeLang(lang);
  const t = DICT[code];
  if (host === UNKNOWN_HOST) return code === 'zh' ? t.onUnknownHost : `${t.onHostPrefix}${t.unknownHost}`;
  return `${t.onHostPrefix}${bdiFn(host)}`;
}

export const configError = (error, lang = 'en') => (Object.hasOwn(textOf(lang).configErrors, error) ? textOf(lang).configErrors[error] : error);

export function sourceProblem(s, clockFn, bdiFn, lang = 'en') {
  const code = normalizeLang(lang);
  const t = DICT[code];
  if (!s.name.startsWith('host:')) {
    const [kind, ...rest] = s.name.split(':');
    const kindText = Object.hasOwn(t.kinds, kind) ? t.kinds[kind] : kind;
    let target = '';
    if (rest.length) {
      if (kind === 'items' && rest.length >= 2 && rest[0] === UNKNOWN_HOST) {
        target = `:${t.unknownHost}:${bdiFn(rest.slice(1).join(':'))}`;
      } else {
        target = `:${bdiFn(rest.join(':'))}`;
      }
    }
    const words = s.note === 'old'
      ? `${t.oldPrefix}${clockFn(s.lastGoodAt)}`
      : s.note === 'not read' ? t.notRead : s.note === 'list not complete' ? t.listNotComplete : s.note;
    return `${kindText}${target}${t.colon}${words}`;
  }
  const name = s.name === `host:${UNKNOWN_HOST}` ? t.aComputer : bdiFn(s.name.slice(5));
  if (s.note === 'off') return `${name} ${t.hostOff}`;
  if (s.note === 'not read') return `${name} ${t.hostNotRead}`;
  const words = s.note === 'old'
    ? `${t.oldPrefix}${clockFn(s.lastGoodAt)}`
    : s.note === 'list not complete' ? t.listNotComplete : s.note;
  return `${name}${t.colon}${words}`;
}

export function headSummary(problemList, readAt, clockFn, lang = 'en') {
  const t = textOf(lang);
  const timeText = readAt === null ? t.notRead : `${t.dataFrom}${clockFn(readAt)}`;
  return `${[...problemList, timeText].join(t.joinPeriod)}${t.period}`;
}

const clock = (ms) => new Date(ms).toTimeString().slice(0, 5);
const day = (ms) => new Date(ms).toDateString();

function when(ms, now, lang) {
  if (day(ms) === day(now)) return clock(ms);
  if (normalizeLang(lang) === 'zh') {
    const d = new Date(ms);
    return `${d.getMonth() + 1}${DICT.zh.monthUnit}${d.getDate()}${DICT.zh.dayUnit} ${clock(ms)}`;
  }
  return `${day(ms).slice(4)}, ${clock(ms)}`;
}

// The line at the top, or null when the page is current. `every` is the poll interval.
export function bannerLine({ answeredAt, dataAt, failure }, now, every, lang = 'en') {
  const code = normalizeLang(lang);
  const t = DICT[code];
  if (failure === null && answeredAt === null) return t.reading;
  // The page has its own age limit: after sleep, old desks must not look current.
  const old = answeredAt !== null && (now < answeredAt || now - answeredAt >= 3 * every);
  if (failure === null && !old) return null;
  const what = failure === null ? t.stale : t.failures[failure];
  const sep = code === 'zh' ? '' : ' ';
  if (dataAt) return `${what}${sep}${t.lastGood}${when(dataAt, now, code)}${t.period}`;
  return failure === 'refused' ? what : `${what}${sep}${t.noDataYet}`;
}
