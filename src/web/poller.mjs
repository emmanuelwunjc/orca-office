// The poll of /data and its states. No DOM, so node can test it.
import { bannerLine, normalizeLang, readLang, writeLang } from './i18n.mjs';

export const TIME_LIMIT = 30000;

// The line at the top, or null when the page is current. `every` is the poll interval.
export const line = (state, now, every, lang = 'en') => bannerLine(state, now, every, lang);

// The state after a request with no reply. The first build of the data can need more than one
// time limit, so the first limit before the first answer keeps "Reading.".
export function noReply(state, error) {
  const slow = error?.name === 'TimeoutError' && state.answeredAt === null && !state.slow;
  return slow ? { ...state, slow: true } : { ...state, failure: 'unreached' };
}

// The request header with the key from the part of the address after "#".
export function send(hash) {
  const key = hash.slice(1);
  return /^[\x21-\x7e]+$/.test(key) ? { 'x-office-key': key } : {};
}

// Pure poll and language toggle controller. Keeps in-flight replies aligned with the active language.
export function createLangPoller(opts = {}) {
  const {
    initialLang, read = readLang, write = writeLang, getHash = () => '', fetchData,
    onShell = () => {}, onFragment = () => null, onBanner = () => {},
    isVisible = () => true, now = Date.now, schedule = () => null, clear = () => {}, every = 0,
  } = opts;
  let lang = initialLang !== undefined ? normalizeLang(initialLang) : read();
  let state = { answeredAt: null, dataAt: null, failure: null };
  let busy = false;
  let refetch = false;
  let timer;

  const paint = () => onBanner(state, lang);
  onShell(lang);
  paint();

  const poll = async () => {
    if (busy || !isVisible()) return;
    busy = true;
    refetch = false;
    clear(timer);
    const reqLang = lang;
    let stale = false;
    try {
      const reply = await fetchData({ ...send(getHash()), 'x-office-lang': reqLang });
      if (reqLang !== lang) stale = true;
      else if (!reply.ok) state = { ...state, failure: reply.status === 403 ? 'refused' : 'error' };
      else {
        const html = await reply.text();
        if (reqLang !== lang) stale = true;
        else {
          const dataAt = onFragment(html);
          const failure = reply.headers?.get?.('x-office-agents') === 'failed' ? 'agents' : null;
          state = { answeredAt: now(), dataAt: dataAt ?? state.dataAt, failure };
        }
      }
    } catch (error) {
      if (reqLang !== lang) stale = true;
      else state = noReply(state, error);
    } finally {
      busy = false;
      paint();
      if (refetch || stale) { refetch = false; poll(); }
      else if (every > 0) timer = schedule(poll, every);
    }
  };

  const toggle = () => {
    lang = lang === 'zh' ? 'en' : 'zh';
    write(lang);
    onShell(lang);
    paint();
    if (busy) refetch = true;
    else poll();
  };

  return { get lang() { return lang; }, get state() { return state; }, toggle, poll, paint };
}
