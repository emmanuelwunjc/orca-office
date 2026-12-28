// The check script of the card and its line. It runs in the browser, on the demo page:
//   npx -y agent-browser eval "$(cat tests/card-lines.browser.js)"
// It opens the card of each desk and counts what the browser draws.
// `sheetOverDesk` names the desks that their bottom sheet covers, with the desk in the middle and at the bottom.
(async () => {
  const wait = () => new Promise((ok) => setTimeout(ok, 60));
  const rect = (node) => node.getBoundingClientRect();
  const over = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
  const crosses = ([p, q], b) => Math.min(p.x, q.x) < b.right - 0.5 && Math.max(p.x, q.x) > b.left + 0.5
    && Math.min(p.y, q.y) < b.bottom - 0.5 && Math.max(p.y, q.y) > b.top + 0.5;
  const onEdge = (p, b) => p.x >= b.left - 1 && p.x <= b.right + 1 && p.y >= b.top - 1 && p.y <= b.bottom + 1
    && Math.min(Math.abs(p.x - b.left), Math.abs(p.x - b.right), Math.abs(p.y - b.top), Math.abs(p.y - b.bottom)) <= 1;
  const texts = () => {
    const found = [];
    const walker = document.createTreeWalker(document.getElementById('app'), NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.trim() || node.parentElement.closest('.card, .sr')) continue;
      range.selectNodeContents(node);
      found.push(...[...range.getClientRects()].filter((r) => r.width && r.height));
    }
    return found;
  };
  if (!document.querySelector('.desk')) return { fault: 'no desks on the page' };
  const report = { window: `${innerWidth}x${innerHeight}`, desks: 0, lines: 0, sheets: 0, noLine: [], crossing: [], covered: [], notOnDesk: [], notSelected: [], sheetOverDesk: [] };
  for (const key of [...document.querySelectorAll('.desk')].map((d) => d.dataset.key)) {
    const desk = document.querySelector(`.desk[data-key="${CSS.escape(key)}"]`);
    const title = desk.querySelector('.task').textContent;
    report.desks += 1;
    desk.scrollIntoView({ block: 'center' });
    await wait();
    desk.click();
    await wait();
    const card = document.querySelector('.card:popover-open');
    if (card?.dataset.key !== key) { report.noLine.push({ title, reason: 'no card' }); continue; }
    if (desk.getAttribute('aria-pressed') !== 'true' || getComputedStyle(desk).outlineStyle === 'none') report.notSelected.push(title);
    const path = document.querySelector('#tie path');
    const style = getComputedStyle(path);
    const visible = style.visibility === 'visible' && style.display !== 'none' && style.stroke !== 'none' && parseFloat(style.strokeWidth) > 0;
    const sheet = card.dataset.sheet;
    if (sheet) report.sheets += 1;
    if (path.getAttribute('d') && visible && path.getTotalLength() > 0) {
      report.lines += 1;
      const points = [...path.getAttribute('d').matchAll(/[ML]([-\d.]+) ([-\d.]+)/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
      const parts = points.slice(1).map((q, i) => [points[i], q]);
      const boxes = [...texts(), ...[...document.querySelectorAll('.desk')].filter((d) => d !== desk).map(rect)];
      if (parts.some((part) => boxes.some((b) => crosses(part, b)) || crosses(part, rect(desk)) || crosses(part, rect(card)))) report.crossing.push(title);
      if (!onEdge(points.at(-1), rect(desk)) || !onEdge(points[0], rect(card))) report.notOnDesk.push(title);
    } else {
      report.noLine.push({ title, reason: sheet ? `bottom sheet: ${sheet}` : 'no line and no bottom sheet' });
    }
    if (!sheet && [...document.querySelectorAll('.desk, .sign')].some((node) => over(rect(card), rect(node)))) report.covered.push(title);
    const hidden = () => card.dataset.sheet && over(rect(card), rect(desk));
    const inMiddle = hidden();
    desk.scrollIntoView({ block: 'end' });
    await wait();
    if (inMiddle || hidden()) report.sheetOverDesk.push(title);
    card.querySelector('.close').click();
    await wait();
  }
  return report;
})()
