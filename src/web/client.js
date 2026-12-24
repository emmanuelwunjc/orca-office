// The browser part. It reads /data with the key and updates the data parts in place.
export const TIME_LIMIT = 30000;
const WORDS = {
  refused: 'Open your bookmark with the key.',
  unreached: 'The server does not answer.',
  error: 'The server gave an error.',
  agents: 'The agent read failed.',
};

const clock = (ms) => new Date(ms).toTimeString().slice(0, 5); // local HH:MM
const day = (ms) => new Date(ms).toDateString();
const when = (ms, now) => (day(ms) === day(now) ? clock(ms) : `${day(ms).slice(4)}, ${clock(ms)}`);

// The line at the top, or null when the page is current. `every` is the poll interval.
export function line({ answeredAt, dataAt, failure }, now, every) {
  if (failure === null && answeredAt === null) return 'Reading.';
  // The page has its own age limit: after sleep, old desks must not look current.
  const old = answeredAt !== null && (now < answeredAt || now - answeredAt >= 3 * every);
  if (failure === null && !old) return null;
  const what = failure === null ? 'No new answer from the server.' : WORDS[failure];
  if (dataAt) return `${what} Last good data: ${when(dataAt, now)}.`;
  return failure === 'refused' ? what : `${what} No data yet.`;
}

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

if (typeof document !== 'undefined') {
  const app = document.getElementById('app');
  const banner = document.getElementById('line');
  const every = Number(app.dataset.every);
  const sources = new WeakMap(); // the HTML each node came from. The live node can differ (selected desk)
  let state = { answeredAt: null, dataAt: null, failure: null };
  let picked = history.state?.desk;
  let busy = false;
  let timer;

  const desks = () => [...app.querySelectorAll('.desk')];

  const pick = () => {
    for (const desk of desks()) desk.setAttribute('aria-pressed', desk.dataset.key === picked);
    let found = false;
    for (const detail of app.querySelectorAll('.detail')) {
      detail.hidden = detail.dataset.key !== picked;
      found ||= !detail.hidden;
    }
    document.getElementById('none').hidden = found;
  };

  const remember = (node, next) => {
    sources.set(node, next.outerHTML);
    [...node.children].forEach((child, i) => { if (child.dataset.key !== undefined) remember(child, next.children[i]); });
  };

  // Makes the children of `live` equal to those of `next`, by data-key. An equal node stays.
  const patch = (live, next) => {
    const before = new Map([...live.children].map((node) => [node.dataset.key, node]));
    const wanted = [...next.children].map((fresh) => {
      const node = before.get(fresh.dataset.key);
      before.delete(fresh.dataset.key);
      if (node && sources.get(node) === fresh.outerHTML) return node;
      if (node?.querySelector(':scope > [data-key]') && fresh.querySelector(':scope > [data-key]')) {
        patch(node, fresh);
        sources.set(node, fresh.outerHTML);
        return node;
      }
      const added = document.importNode(fresh, true);
      remember(added, fresh);
      node?.replaceWith(added);
      return added;
    });
    wanted.forEach((node, i) => { if (live.children[i] !== node) live.insertBefore(node, live.children[i] ?? null); });
    while (live.children.length > wanted.length) live.lastElementChild.remove();
  };

  // Updates the data parts, then puts focus and scroll positions back.
  const show = (html) => {
    const next = new DOMParser().parseFromString(html, 'text/html');
    const focused = app.contains(document.activeElement) ? document.activeElement.dataset.key : undefined;
    const scrolls = [document.scrollingElement, ...app.querySelectorAll('.floor, .waits, .projects, #details')]
      .map((node) => [node, node.scrollTop]);
    const head = next.querySelector('[data-from="head"]');
    app.className = head.dataset.view;
    for (const part of app.querySelectorAll('[data-part]')) patch(part, next.querySelector(`[data-from="${part.dataset.part}"]`));
    pick();
    if (focused !== undefined && document.activeElement?.dataset.key !== focused) {
      desks().find((desk) => desk.dataset.key === focused)?.focus({ preventScroll: true });
    }
    for (const [node, top] of scrolls) node.scrollTop = top;
    return Number(head.dataset.at) || null;
  };

  const paint = () => {
    const text = line(state, Date.now(), every);
    if (banner.textContent !== (text ?? '')) banner.textContent = text ?? '';
    banner.hidden = text === null;
    app.toggleAttribute('data-old', text !== null);
  };

  const poll = async () => {
    if (busy || document.visibilityState !== 'visible') return;
    busy = true;
    clearTimeout(timer);
    try {
      const reply = await fetch('/data', { headers: send(location.hash), cache: 'no-store', signal: AbortSignal.timeout(TIME_LIMIT) });
      if (!reply.ok) {
        state = { ...state, failure: reply.status === 403 ? 'refused' : 'error' };
      } else {
        const dataAt = show(await reply.text());
        const failure = reply.headers.get('x-office-agents') === 'failed' ? 'agents' : null;
        state = { answeredAt: Date.now(), dataAt: dataAt ?? state.dataAt, failure };
      }
    } catch (error) {
      state = noReply(state, error);
    } finally {
      busy = false;
      paint();
      timer = setTimeout(poll, every);
    }
  };

  app.addEventListener('click', (event) => {
    const desk = event.target.closest('.desk');
    if (!desk) return;
    picked = desk.dataset.key;
    history.replaceState({ desk: picked }, ''); // no address: the part after "#" holds the key
    pick();
  });
  document.addEventListener('visibilitychange', () => { paint(); poll(); });
  window.addEventListener('hashchange', poll);
  setInterval(paint, every / 4);
  poll();
}
