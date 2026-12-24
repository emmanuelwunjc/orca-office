// The Shiba Inu at the desk. One function: state in, SVG out. Only this file knows how the dog looks.
//   dog('green' | 'red' | 'yellow' | 'gray' | 'free')  ->  '<svg class="dog" ...>...</svg>', or '' for a free desk.
// The drawing fills a 200 x 112 box. Its bottom edge is the desk top. The page gives the state colour in --c.

export const dogCss = `
.dog { --fur:oklch(69% .155 56); --fur-shade:oklch(61% .14 50); --cream:oklch(95% .04 85); --line:oklch(29% .05 45); --nose:oklch(19% .01 50); --tongue:oklch(73% .13 15); --paper:oklch(98.5% .005 85); }
.dog * { stroke-linecap:round; stroke-linejoin:round; }
.dog .fur { fill:var(--fur); stroke:var(--line); stroke-width:2.5; }
.dog .cream { fill:var(--cream); stroke:none; }
.dog .paw { fill:var(--cream); stroke:var(--line); stroke-width:2.2; }
.dog .pad { fill:var(--tongue); stroke:none; }
.dog .toe { fill:none; stroke:var(--line); stroke-width:1.6; }
.dog .edge { fill:none; stroke:var(--line); }
.dog .limb { fill:none; stroke:var(--fur); }
.dog .stripe { fill:none; stroke:var(--cream); stroke-width:4.5; }
.dog .eye, .dog .nose { fill:var(--nose); stroke:none; }
.dog .glint { fill:var(--cream); stroke:none; }
.dog .mouth { fill:none; stroke:var(--line); stroke-width:1.8; }
.dog .tongue { fill:var(--tongue); stroke:var(--line); stroke-width:1.4; }
.dog .scarf { fill:var(--c); stroke:var(--line); stroke-width:2; }
.dog .zed { fill:none; stroke:var(--c); stroke-width:3.5; }
.dog .ghost { fill:var(--paper); stroke:var(--c); stroke-width:2.8; stroke-dasharray:5 6; }
@media (prefers-reduced-motion:no-preference) {
  .dog .wag { transform-origin:80px 98px; animation:dog-wag .45s ease-in-out infinite alternate; }
  .dog .wave { transform-origin:122px 86px; animation:dog-wave 1.1s ease-in-out infinite alternate; }
  .dog .snore { animation:dog-snore 2.4s ease-in-out infinite alternate; }
}
@keyframes dog-wag { from { transform:rotate(-5deg); } to { transform:rotate(7deg); } }
@keyframes dog-wave { from { transform:rotate(-5deg); } to { transform:rotate(8deg); } }
@keyframes dog-snore { to { opacity:.35; } }`;

const path = (cls, d, extra = '') => `<path class="${cls}" d="${d}"${extra}/>`;
const oval = (cls, x, y, rx, ry = rx) => `<ellipse class="${cls}" cx="${x}" cy="${y}" rx="${rx}" ry="${ry}"/>`;
// a thick limb or tail: a dark line with the fur line on top
const limb = (d, w) => path('edge', d, ` stroke-width="${w + 4.5}"`) + path('limb', d, ` stroke-width="${w}"`);

// The head is drawn around 0,0.
const HEAD = 'M-29 -5C-29 -24 -15 -29 0 -29C15 -29 29 -24 29 -5C36 9 27 23 0 25C-27 23 -36 9 -29 -5Z';
const EAR_L = 'M-28 -12L-24 -40Q-22 -45 -17 -42L-4 -27Z';
const EAR_R = 'M28 -12L24 -40Q22 -45 17 -42L4 -27Z';
const ears = () => path('fur', EAR_L) + path('fur', EAR_R) + path('cream', 'M-23 -20L-21 -36L-11 -27Z') + path('cream', 'M23 -20L21 -36L11 -27Z');
const muzzle = 'M-29 7C-22 -1 -12 3 -8 -3C-5 -8 5 -8 8 -3C12 3 22 -1 29 7C28 18 15 23.5 0 23.5C-15 23.5 -28 18 -29 7Z';
const brows = () => oval('cream', -12, -15, 5, 3.6) + oval('cream', 12, -15, 5, 3.6);
const nose = path('nose', 'M-5.5 2Q0 -1 5.5 2Q4 8.5 0 9Q-4 8.5 -5.5 2Z');
const smile = path('mouth', 'M0 9V12M-7 12Q-3.5 17 0 12Q3.5 17 7 12');
const openEyes = (side = 0) => [-13, 13].map((x) => oval('eye', x + side * 1.5, -5, 3.8, 4.6) + oval('glint', x + side * 3 + 0.3, -6.5, 1.5)).join('');
const shutEyes = () => path('mouth', 'M-18 -6Q-13 -1 -8 -6M8 -6Q13 -1 18 -6', ' stroke-width="2.6"');

// look: how far the face is turned to the screen on the right
const head = (x, y, { turn = 0, tilt = 0, eyes = openEyes(), mouth = smile } = {}) =>
  `<g transform="translate(${x} ${y}) rotate(${tilt})">${ears()}${path('fur', HEAD)}`
  + `<g transform="translate(${turn} 0) scale(${turn ? 0.72 : 1} 1)">${path('cream', muzzle)}${brows()}${eyes}${nose}${mouth}</g></g>`;

const BODY = 'M75 108C73 84 82 68 100 68C118 68 127 84 125 108Z';
const chest = path('cream', 'M100 74C112 76 115 92 113 106H87C85 92 88 76 100 74Z');
const TAIL = 'M80 98C62 102 47 90 49 75C51 61 68 57 73 67C77 75 69 82 63 77';
const tail = (cls = '') => `<g class="${cls}">${limb(TAIL, 12)}${path('stripe', 'M76 96C62 97 54 88 54 77C55 68 64 64 68 69')}</g>`;
const scarf = path('scarf', 'M76 70Q100 82 124 70L121 79L100 95L79 79Z');
const paw = (x, y) => oval('paw', x, y, 11, 7.5) + path('toe', `M${x - 4} ${y + 2}v5M${x + 3} ${y + 2}v5`);
const TAIL_OUTLINE = 'M80 104C55 107 40 92 43 73C46 53 72 49 80 64C86 75 77 88 65 84C59 81 61 71 69 74';
const sit = () => path('fur', BODY) + chest;

const POSE = {
  // both paws on the keyboard, looks at the screen, the tail wags
  green: () => `${tail('wag')}${sit()}${head(99, 49, { turn: 13, tilt: 4, eyes: openEyes(1) })}${scarf}${limb('M81 82Q74 98 86 103', 11)}${limb('M119 82Q126 98 114 103', 11)}${paw(87, 104)}${paw(113, 104)}`,
  // one paw up, looks at the viewer
  red: () => `${tail()}${sit()}${head(98, 50, { mouth: smile + path('tongue', 'M-4 13.5Q-5 22 0 22Q5 22 4 13.5Q0 15 -4 13.5Z') })}${scarf}`
    + `${limb('M81 82Q74 98 86 103', 11)}${paw(87, 104)}`
    + `<g class="wave">${limb('M119 88Q148 86 147 56', 12)}${oval('paw', 147, 44, 12, 13)}${oval('pad', 147, 48, 5.5, 4.5)}${[[-7, 40], [0, 36], [7, 40]].map(([dx, y]) => oval('pad', 147 + dx, y, 2.6, 3)).join('')}</g>`,
  // sleeps with the head on the desk
  yellow: () => `${tail()}${path('fur', 'M72 108C68 76 86 60 104 62C124 64 132 86 128 108Z')}${path('scarf', 'M122 82Q138 84 140 96Q132 94 124 100Z')}`
    + `${head(100, 80, { tilt: 11, eyes: shutEyes(), mouth: path('mouth', 'M0 9V12M-5 13Q0 16 5 13') })}${paw(78, 105)}${paw(122, 105)}`
    + `<g class="snore">${path('zed', 'M134 30H146L134 42H146')}${path('zed', 'M154 14H162L154 22H162')}</g>`,
  // only the outline
  gray: () => `${path('ghost', TAIL_OUTLINE)}${path('ghost', BODY)}<g transform="translate(100 49)">${path('ghost', EAR_L)}${path('ghost', EAR_R)}${path('ghost', HEAD)}</g>`,
};

export const dog = (state) => (POSE[state]
  ? `<svg class="dog" viewBox="0 0 200 112" width="200" height="112" overflow="visible" aria-hidden="true">${POSE[state]()}</svg>`
  : '');
