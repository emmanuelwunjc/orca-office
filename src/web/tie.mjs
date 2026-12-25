// The place of the card and the path of its line. Pure: boxes are { left, top, right, bottom }.
const CLEAR = 3; // the distance of a grid line from a box edge
const BEND = 24; // one bend costs as much as this length, so the line has few bends

const touch = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

// The distance between two boxes, then between their centers (to order equal places).
const far = (a, b) => Math.hypot(Math.max(b.left - a.right, a.left - b.right, 0), Math.max(b.top - a.bottom, a.top - b.bottom, 0))
  + Math.hypot(a.left + a.right - b.left - b.right, a.top + a.bottom - b.top - b.bottom) / 1000;

// Each place for a box of `size` in the window that is over no box of `avoid`, the nearest to `desk` first.
export function places(size, desk, avoid, view, gap) {
  const axis = (start, end, length, most) => [...new Set([
    gap, most - length - gap, desk[start], desk[end] - length,
    ...avoid.flatMap((b) => [b[end] + gap, b[start] - gap - length]),
  ])].filter((at) => at >= 0 && at + length <= most);
  const xs = axis('left', 'right', size.width, view.width);
  const ys = axis('top', 'bottom', size.height, view.height);
  const found = [];
  for (const left of xs) {
    for (const top of ys) {
      const card = { left, top, right: left + size.width, bottom: top + size.height };
      const wide = { left: left - gap, top: top - gap, right: card.right + gap, bottom: card.bottom + gap };
      if (!avoid.some((b) => touch(wide, b))) found.push(card);
    }
  }
  return found.sort((a, b) => far(a, desk) - far(b, desk));
}

// Line ends on the four sides of a box. The search starts `out` from the edge; `at` is the edge.
export function sides({ left, top, right, bottom }, out) {
  return [0.5, 0.25, 0.75].flatMap((part) => {
    const x = left + (right - left) * part;
    const y = top + (bottom - top) * part;
    return [
      { x, y: top - out, at: { x, y: top } }, { x, y: bottom + out, at: { x, y: bottom } },
      { x: left - out, y, at: { x: left, y } }, { x: right + out, y, at: { x: right, y } },
    ];
  });
}

// A small binary heap of [cost, value].
function push(heap, item) {
  let at = heap.push(item) - 1;
  for (let up = (at - 1) >> 1; at > 0 && heap[up][0] > item[0]; at = up, up = (at - 1) >> 1) heap[at] = heap[up];
  heap[at] = item;
}
function pop(heap) {
  const first = heap[0];
  const last = heap.pop();
  if (!heap.length) return first;
  let at = 0;
  for (let down = 1; down < heap.length; at = down, down = 2 * at + 1) {
    if (down + 1 < heap.length && heap[down + 1][0] < heap[down][0]) down += 1;
    if (heap[down][0] >= last[0]) break;
    heap[at] = heap[down];
  }
  heap[at] = last;
  return first;
}

// The shortest path of straight parts from a start to an end that goes through no box, or null.
// The grid has a line beside each box edge and through each end. A step is along one grid line.
export function route(starts, ends, boxes) {
  const lines = (axis, low, high) => [...new Set([
    ...boxes.flatMap((b) => [b[low] - CLEAR, b[high] + CLEAR]), ...[...starts, ...ends].map((p) => p[axis]),
  ])].sort((a, b) => a - b);
  const xs = lines('x', 'left', 'right');
  const ys = lines('y', 'top', 'bottom');
  const width = xs.length;
  const index = (p) => ys.indexOf(p.y) * width + xs.indexOf(p.x);

  // shut[0][n]: the step right from node n goes through a box. shut[1][n]: the step down.
  const shut = [new Uint8Array(width * ys.length), new Uint8Array(width * ys.length)];
  for (const b of boxes) {
    for (let j = 0; j < ys.length; j += 1) {
      for (let i = 0; i < width; i += 1) {
        const x = xs[i];
        const y = ys[j];
        if (y > b.top && y < b.bottom && x < b.right && xs[i + 1] > b.left) shut[0][j * width + i] = 1;
        if (x > b.left && x < b.right && y < b.bottom && ys[j + 1] > b.top) shut[1][j * width + i] = 1;
      }
    }
  }

  // A state is a node and the direction of the last step: node * 2 + (0 across, 1 down).
  const cost = new Float64Array(width * ys.length * 2).fill(Infinity);
  const from = new Int32Array(cost.length).fill(-1);
  const heap = [];
  const reach = (state, total, last) => {
    if (total >= cost[state]) return;
    cost[state] = total;
    from[state] = last;
    push(heap, [total, state]);
  };
  for (const start of starts) for (const way of [0, 1]) reach(index(start) * 2 + way, 0, -1);
  const goals = new Map(ends.map((end) => [index(end), end]));

  while (heap.length) {
    const [total, state] = pop(heap);
    if (total > cost[state]) continue;
    const node = state >> 1;
    const way = state & 1;
    const i = node % width;
    const j = (node - i) / width;
    if (goals.has(node)) {
      const path = [];
      for (let s = state; s !== -1; s = from[s]) path.unshift({ x: xs[(s >> 1) % width], y: ys[Math.floor((s >> 1) / width)] });
      const start = starts.find((p) => p.x === path[0].x && p.y === path[0].y);
      const end = goals.get(node);
      if (start.at) path.unshift(start.at);
      if (end.at) path.push(end.at);
      // Only the ends and the bends.
      return path.filter((p, at) => at === 0 || at === path.length - 1
        || !((path[at - 1].x === p.x && p.x === path[at + 1].x) || (path[at - 1].y === p.y && p.y === path[at + 1].y)));
    }
    const step = (next, turn, length) => reach(next * 2 + turn, total + length + (turn === way ? 0 : BEND), state);
    if (i + 1 < width && !shut[0][node]) step(node + 1, 0, xs[i + 1] - xs[i]);
    if (i > 0 && !shut[0][node - 1]) step(node - 1, 0, xs[i] - xs[i - 1]);
    if (j + 1 < ys.length && !shut[1][node]) step(node + width, 1, ys[j + 1] - ys[j]);
    if (j > 0 && !shut[1][node - width]) step(node - width, 1, ys[j] - ys[j - 1]);
  }
  return null;
}
