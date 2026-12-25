// The browser part. It reads /data with the key, updates the data parts in place, and shows the card.
import { places, route, sides } from './tie.mjs';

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
  const opener = new WeakMap(); // the desk that each card was opened from
  let state = { answeredAt: null, dataAt: null, failure: null };
  let picked = history.state?.desk; // the selected desk
  let refocus = picked; // after a reload, the selected desk gets the focus one time
  let busy = false;
  let timer;

  const desks = () => [...app.querySelectorAll('.desk')];

  const pick = () => {
    for (const desk of desks()) desk.setAttribute('aria-pressed', desk.dataset.key === picked);
  };

  // The card. One is open at most: the one with the focus in it, else under the pointer, else
  // at the desk with the focus, else the kept one.
  const OPEN_AFTER = 200; // ms. The pointer can cross a desk on its way to a card
  const CLOSE_AFTER = 400; // ms. The pointer has this time to reach the card
  const GRID_TRIES = 12; // places for the card that are tried for a line
  const tie = document.querySelector('#tie path');
  const narrow = matchMedia('(max-width: 60rem)');
  let kept = null;
  let over = null;
  let focused = null;
  let shown = null;
  let shut = null; // the desk whose card was just closed: its focus and pointer do not open it again
  let hover;
  let hovered = null;
  let frame = 0;

  const cardOf = (key) => [...app.querySelectorAll('.card')].find((card) => card.dataset.key === key);
  const deskOf = (key) => desks().find((desk) => desk.dataset.key === key);
  // The item in the quiet corner that took the place of a desk.
  const cornerOf = (key) => app.querySelector(`.corner [data-desks~="${CSS.escape(key)}"]`);
  const keyOf = (node) => node?.closest?.('.desk, .card')?.dataset.key ?? null;

  // The boxes of all text outside the cards, one box for each line of text.
  const textBoxes = () => {
    const found = [];
    const walker = document.createTreeWalker(app, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.trim() || node.parentElement.closest('.card, .sr')) continue;
      range.selectNodeContents(node);
      found.push(...[...range.getClientRects()].filter((r) => r.width && r.height));
    }
    return found;
  };
  const grow = ({ left, top, right, bottom }, by) => ({ left: left - by, top: top - by, right: right + by, bottom: bottom + by });

  // Puts the card near its desk and draws the line. Without a place it is a bottom sheet.
  const place = (card, desk) => {
    card.removeAttribute('data-sheet');
    card.style.left = card.style.top = '';
    const sheet = (why) => { card.dataset.sheet = why; };
    if (narrow.matches) return sheet('narrow window');
    const view = { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight };
    const at = desk.getBoundingClientRect();
    if (at.bottom <= 0 || at.top >= view.height) return sheet('desk not in the window');
    const gap = parseFloat(getComputedStyle(card).getPropertyValue('--card-gap'))
      * parseFloat(getComputedStyle(document.documentElement).fontSize);
    const all = desks();
    const avoid = [...all, ...app.querySelectorAll('.sign')].map((node) => node.getBoundingClientRect());
    const size = { width: card.offsetWidth, height: card.offsetHeight };
    const text = textBoxes();
    const others = [...all.filter((d) => d !== desk).map((d) => d.getBoundingClientRect()), ...text].map((b) => grow(b, 1));
    // A place over no text comes first: the card does not hide the header or the waiting band.
    const hides = (spot) => text.some((b) => spot.left < b.right && spot.right > b.left && spot.top < b.bottom && spot.bottom > b.top);
    const spots = places(size, at, avoid, view, gap).map((spot) => [hides(spot), spot]).sort((a, b) => a[0] - b[0]);
    for (const [, spot] of spots.slice(0, GRID_TRIES)) {
      const path = route(sides(spot, 4), sides(at, 4), [...others, grow(at, 2), grow(spot, 2)]);
      if (!path) continue;
      card.style.left = `${spot.left}px`;
      card.style.top = `${spot.top}px`;
      tie.setAttribute('d', path.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(''));
      return undefined;
    }
    return sheet('no free place');
  };

  const draw = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    const inside = document.activeElement?.closest('.card')?.dataset.key; // hover does not take the focus away
    shown = narrow.matches ? kept : inside ?? over ?? focused ?? kept;
    const card = cardOf(shown);
    const desk = deskOf(shown);
    for (const other of app.querySelectorAll('.card:popover-open')) if (other !== card) other.hidePopover();
    for (const other of desks()) other.toggleAttribute('data-shown', other === desk);
    tie.removeAttribute('d');
    if (!card || !desk) return;
    // The source puts the card after its desk in the Tab order. An update can make a new desk node.
    if (opener.get(card) !== desk || !card.matches(':popover-open')) {
      const held = card.contains(document.activeElement) ? document.activeElement : null;
      if (card.matches(':popover-open')) card.hidePopover();
      card.showPopover({ source: desk });
      opener.set(card, desk);
      held?.focus({ preventScroll: true });
    }
    place(card, desk);
  };
  const soon = () => { frame ||= requestAnimationFrame(draw); };

  const close = () => {
    const desk = deskOf(shown);
    shut = shown;
    kept = over = focused = hovered = null;
    clearTimeout(hover);
    document.activeElement?.blur(); // else draw() keeps the card that has the focus
    draw();
    desk?.focus({ preventScroll: true });
  };

  // The pointer is over the desk or card of `key`, or over none.
  const point = (key) => {
    if (key === hovered) return;
    hovered = key;
    if (key !== shut) shut = null;
    clearTimeout(hover);
    if (key !== shut || key === null) hover = setTimeout(() => { over = key; soon(); }, key ? OPEN_AFTER : CLOSE_AFTER);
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
        for (const name of ['class', 'aria-label']) {
          if (fresh.hasAttribute(name)) node.setAttribute(name, fresh.getAttribute(name));
        }
        sources.set(node, fresh.outerHTML);
        return node;
      }
      const added = document.importNode(fresh, true);
      remember(added, fresh);
      node?.replaceWith(added);
      return added;
    });
    // Old nodes go first: a node that moves closes its popover.
    for (const node of before.values()) node.remove();
    wanted.forEach((node, i) => { if (live.children[i] !== node) live.insertBefore(node, live.children[i] ?? null); });
    while (live.children.length > wanted.length) live.lastElementChild.remove();
  };

  // Updates the data parts, then puts focus and scroll positions back.
  const show = (html) => {
    const next = new DOMParser().parseFromString(html, 'text/html');
    const active = app.contains(document.activeElement) ? document.activeElement : null;
    const inCard = active?.closest('.card')?.dataset.key;
    const onDesk = active?.matches('.desk') ? active.dataset.key : undefined;
    const item = active?.closest('.corner li');
    const scrolls = [document.scrollingElement, ...app.querySelectorAll('.floor, .waits, .card')]
      .map((node) => [node, node.scrollTop]);
    const head = next.querySelector('[data-from="head"]');
    for (const part of app.querySelectorAll('[data-part]')) patch(part, next.querySelector(`[data-from="${part.dataset.part}"]`));
    pick();
    const back = onDesk ?? refocus;
    refocus = undefined;
    draw(); // opens a card that the update closed
    if (inCard !== undefined && !document.activeElement?.closest('.card')) {
      cardOf(inCard)?.querySelector('.close').focus({ preventScroll: true });
    } else if (back !== undefined && document.activeElement?.dataset.key !== back) {
      deskOf(back)?.focus({ preventScroll: true });
    }
    // The desk of the focus can move into the corner. The focus goes with it, not to the page body.
    const gone = inCard ?? back;
    if (gone !== undefined && !deskOf(gone)) cornerOf(gone)?.focus({ preventScroll: true });
    // And back: the focus of a corner item goes to the desk that returns, else to the new item.
    if (item && !app.contains(document.activeElement)) {
      const desk = item.dataset.desks.split(' ').map(deskOf).find(Boolean);
      (desk ?? app.querySelector(`.corner li[data-key="${CSS.escape(item.dataset.key)}"]`))?.focus({ preventScroll: true });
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
    if (event.target.closest('.close')) return close();
    const desk = event.target.closest('.desk');
    if (!desk) return undefined;
    kept = picked = desk.dataset.key;
    shut = null;
    // The new card must not lose to the focus in an old one.
    const active = document.activeElement?.closest('.card');
    if (active && active.dataset.key !== kept) document.activeElement.blur();
    history.replaceState({ desk: picked }, ''); // no address: the part after "#" holds the key
    pick();
    draw();
    // Enter and Space give a click with no pointer count.
    if (event.detail === 0) cardOf(kept)?.querySelector('.close').focus();
    return undefined;
  });
  app.addEventListener('focusin', (event) => {
    const key = keyOf(event.target);
    if (key === shut) return;
    shut = null;
    focused = key;
    clearTimeout(hover); // the newest action wins over a pointer that rests on a desk
    over = null;
    soon();
  });
  app.addEventListener('focusout', (event) => {
    if (event.relatedTarget) return; // focusin follows
    focused = null;
    soon();
  });
  document.addEventListener('pointerover', (event) => { if (event.pointerType !== 'touch') point(keyOf(event.target)); });
  document.documentElement.addEventListener('pointerleave', () => point(null));
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && cardOf(shown)) close(); });
  // A scroll inside the card moves nothing on the page.
  document.addEventListener('scroll', (event) => { if (!event.target.closest?.('.card')) soon(); }, { capture: true, passive: true });
  window.addEventListener('resize', soon);
  document.addEventListener('visibilitychange', () => { paint(); poll(); });
  window.addEventListener('hashchange', poll);
  setInterval(paint, every / 4);
  poll();
}
