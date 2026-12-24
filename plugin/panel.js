// The panel page. next() decides what to show. The block at the end does the DOM work.
const EVERY = 15000;
const OLD_AFTER = 60000;
const KEY = 'openBlocks';

export const START = Object.freeze({ html: null, css: '', answeredAt: null, busy: false, open: Object.freeze([]) });

const clock = (ms) => new Date(ms).toTimeString().slice(0, 5); // local HH:MM

// `reply` is one event: null (the timer), { html, css } (an answer), { error } (no answer),
// { toggle, open } (a block opens or closes), { saved } (the open blocks from storage).
export function next(state, reply, now) {
  const s = { ...state };
  let ask = false;
  let html = null;
  if (reply === null) {
    ask = !s.busy;
    s.busy = true;
  } else if (reply.toggle !== undefined) {
    const others = s.open.filter((name) => name !== reply.toggle);
    s.open = reply.open ? [...others, reply.toggle] : others;
  } else if (reply.saved !== undefined) {
    s.open = [...new Set([...s.open, ...reply.saved])];
  } else {
    s.busy = false;
    if (typeof reply.html === 'string') {
      s.answeredAt = now;
      s.css = reply.css;
      if (reply.html !== s.html) html = s.html = reply.html;
    }
  }
  const age = now - s.answeredAt;
  const old = s.answeredAt !== null && (age >= OLD_AFTER || age < 0) ? `Old data, from ${clock(s.answeredAt)}` : null;
  return { state: s, ask, html, css: s.css, old, open: s.open };
}

if (typeof document !== 'undefined') {
  const { orca } = window;
  const style = document.getElementById('css');
  const page = document.getElementById('page');
  const oldLine = document.getElementById('old');
  const blocks = () => [...page.querySelectorAll('details[data-key]')];
  let state = START;

  const openBlocks = () => {
    for (const block of blocks()) block.open = state.open.includes(block.dataset.key);
  };

  // Replace the page, then put focus and scroll position back.
  const show = ({ html, css }) => {
    const focused = document.activeElement?.closest('details[data-key]')?.dataset.key;
    const top = document.scrollingElement.scrollTop;
    style.textContent = css;
    page.innerHTML = html; // render() escapes all text from outside
    openBlocks();
    blocks().find((b) => b.dataset.key === focused)?.querySelector('summary').focus({ preventScroll: true });
    document.scrollingElement.scrollTop = top;
  };

  const step = (event) => {
    const out = next(state, event, Date.now());
    state = out.state;
    if (out.html !== null) show(out);
    oldLine.textContent = out.old ?? '';
    oldLine.hidden = out.old === null;
    if (out.ask) {
      orca.plugin.request('panel.read').then((r) => step(r ?? { error: true }), () => step({ error: true }));
    }
  };

  // "toggle" does not bubble, so listen in the capture phase.
  page.addEventListener('toggle', (event) => {
    const { key } = event.target.dataset;
    if (key === undefined || state.open.includes(key) === event.target.open) return;
    step({ toggle: key, open: event.target.open });
    orca.storage.set(KEY, state.open).catch(() => {});
  }, true);

  orca.storage.get(KEY).then((saved) => {
    if (!Array.isArray(saved)) return;
    step({ saved });
    openBlocks();
  }).catch(() => {});
  step(null);
  setInterval(() => step(null), EVERY);
}
