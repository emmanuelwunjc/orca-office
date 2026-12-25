// The rooms of the office: the job text of each department, and the small drawings. No state.
// A department is looked up by its name in lower case. An unknown name gets a plain shelf.
export const LEADS = 'Leads';
export const NOT_SURE = 'Not sure';
export const HUES = 9; // the tokens --color-dept-0 to --color-dept-8 in style.css

const HIDDEN = 'aria-hidden="true"';
const svg = (cls, box, body, say = HIDDEN) => `<svg class="${cls}" viewBox="${box}" focusable="false" ${say}>${body}</svg>`;
const rect = (x, y, w, h, tone = 'a') => `<rect class="${tone}" x="${x}" y="${y}" width="${w}" height="${h}" rx="2"/>`;
const circle = (x, y, r, tone = 'a') => `<circle class="${tone}" cx="${x}" cy="${y}" r="${r}"/>`;
const path = (d, tone = 'line') => `<path class="${tone}" d="${d}"/>`;

// Each drawing fills a 64 x 40 box and stands on its bottom edge.
const PROPS = {
  table: () => rect(8, 14, 48, 14, 'wood') + path('M14 28V38M50 28V38') + [14, 32, 50].map((x) => circle(x, 7, 5, 'b')).join(''),
  review: () => rect(10, 22, 44, 8, 'wood') + path('M14 30V38M50 30V38') + rect(16, 6, 14, 16, 'b') + path('M19 11H27M19 16H27') + circle(42, 14, 7, 'b') + path('M47 19L54 26'),
  qa: () => rect(8, 30, 48, 8, 'wood') + path('M20 8V22L14 30H32L26 22V8M17 8H29') + path('M38 30V10H46V30M36 10H48'),
  build: () => rect(8, 20, 48, 6, 'wood') + path('M12 26V38M52 26V38') + rect(14, 10, 12, 10) + rect(28, 4, 12, 16, 'b') + path('M44 18L54 8M50 6L56 12'),
  security: () => rect(18, 6, 28, 32) + circle(32, 22, 7, 'b') + path('M32 22V15M24 38V40M40 38V40'),
  release: () => rect(8, 22, 22, 16, 'wood') + rect(32, 26, 24, 12, 'wood') + rect(18, 8, 20, 14, 'b') + path('M19 30H19M28 8V16'),
  cloud: () => rect(16, 4, 32, 34) + path('M20 12H44M20 21H44M20 30H44') + circle(40, 8, 1.5, 'b'),
  communication: () => path('M14 18L40 6V34L14 24Z', 'a') + rect(8, 18, 8, 6, 'b') + path('M46 14Q52 20 46 26M51 10Q60 20 51 30') + path('M20 26V38'),
  intake: () => rect(10, 22, 44, 16, 'wood') + path('M10 28H22L26 33H38L42 28H54') + rect(20, 6, 24, 14, 'b') + path('M20 8L32 16L44 8'),
  shelf: () => rect(10, 6, 44, 32, 'wood') + path('M10 17H54M10 28H54') + rect(16, 9, 6, 8) + rect(24, 9, 6, 8, 'b') + rect(38, 20, 10, 8),
};

const JOBS = {
  leads: 'Run the projects',
  review: 'Check the work',
  qa: 'Test the work',
  build: 'Make the parts',
  security: 'Keep it safe',
  release: 'Ship the work',
  cloud: 'Run the servers',
  communication: 'Write the news',
  intake: 'Sort new requests',
  'not sure': 'No department yet',
};

const own = (map, name) => {
  const key = String(name).toLowerCase();
  return Object.hasOwn(map, key) ? map[key] : null;
};

export const job = (name) => own(JOBS, name) ?? 'Team room';

export function furniture(name) {
  const kind = name === LEADS ? 'table' : Object.hasOwn(PROPS, String(name).toLowerCase()) ? String(name).toLowerCase() : 'shelf';
  return svg('prop', '0 0 64 40', PROPS[kind](), `${HIDDEN} data-prop="${kind}"`);
}

export const plant = svg('plant', '0 0 24 32',
  path('M12 22C2 20 2 10 6 8C10 12 12 16 12 22ZM12 22C22 20 22 10 18 8C14 12 12 16 12 22ZM12 20C7 12 9 4 12 1C15 4 17 12 12 20Z', 'leaf') + path('M5 22H19L17 31H7Z', 'wood'));

// The leads with nothing to do, in the Leads room. Each item is escaped HTML.
export const quietCorner = (items) => `<ul class="corner" data-key="corner" aria-label="Quiet corner">${items.join('')}</ul>`;

// Beside the Leads room: what was finished in the last hour. Each line is escaped HTML. `where` names the computer, or is empty.
export const coffeeCorner = (count, lines, where = '') => '<section class="coffee" data-key="coffee" aria-label="Coffee corner">'
  + `<header class="sign" data-key="sign"><h3>Coffee corner</h3><p>${count} done in the last hour${where}</p></header>`
  + `<ul data-key="lines">${lines.map((line, at) => `<li data-key="line:${at}">${line}</li>`).join('')}</ul></section>`;

// Day from 07:00 to 19:00, local time of the data.
export function windowPane(at) {
  const hour = new Date(at).getHours();
  const day = hour >= 7 && hour < 19;
  const sky = day ? circle(32, 17, 7, 'sun') : path('M36 9A9 9 0 1 0 41 24A7 7 0 0 1 36 9Z', 'moon');
  return svg(`pane ${day ? 'day' : 'night'}`, '0 0 56 34',
    `${rect(2, 2, 52, 30, 'sky')}${sky}${path('M28 2V32M2 17H54')}`, `role="img" aria-label="${day ? 'Day' : 'Night'}"`);
}
