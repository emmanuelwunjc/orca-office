// The style rules of the office page: colors, tokens, the side column and the empty frame.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { page } from '../src/web/page.js';
import { dogCss } from '../src/web/dog.mjs';
import { INTERVALS } from '../src/collect.js';

const read = (name) => readFileSync(new URL(`../src/web/${name}`, import.meta.url), 'utf8');
const css = read('style.css');
// Each way to write a color in CSS: a hex color or a color function. Named colors are not found.
const COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark)\(/gi;

test('the shell holds no data; the CSS is light only, with colors in tokens and enough contrast', () => {
  assert.match(page.shell, /<script type="module" src="\/app\.js">/);
  assert.match(page.shell, new RegExp(`data-every="${INTERVALS.agents + 1000}"`));
  assert.doesNotMatch(page.shell, /style=|<style/);
  assert.match(css, /color-scheme: light/);
  assert.doesNotMatch(css, /prefers-color-scheme|(?<![-\w])(width|height):\s*\d+px/);
  const tokens = Object.fromEntries([...css.matchAll(/--([\w-]+):\s*oklch\(([^)]*)\)/g)].map((m) => [m[1], m[2]]));
  assert.equal(css.match(COLOR).length, Object.keys(tokens).length, 'colors only in tokens');
  const light = (name) => {
    assert.ok(tokens[name], `${name} is a token`);
    const [L, C, H] = tokens[name].split(/[\s/]+/).map((v) => parseFloat(v) / (v.endsWith('%') ? 100 : 1));
    const a = C * Math.cos((H * Math.PI) / 180);
    const b = C * Math.sin((H * Math.PI) / 180);
    const [l, m, s] = [[0.3963377774, 0.2158037573], [-0.1055613458, -0.0638541728], [-0.0894841775, -1.291485548]]
      .map(([x, y]) => (L + x * a + y * b) ** 3);
    const clip = (v) => Math.min(1, Math.max(0, v));
    return 0.2126 * clip(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)
      + 0.7152 * clip(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)
      + 0.0722 * clip(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
  };
  const ratio = (a, b) => { const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  const check = (text, background, least) => {
    const found = ratio(`color-${text}`, `color-${background}`);
    assert.ok(found >= least, `${text} on ${background}: ${found.toFixed(2)}, the minimum is ${least}`);
  };
  // This checks a list of pairs: each text color on each background below. It does not find where the
  // CSS puts text, so add a new pair here. Text never goes on wall, wood, tone, metal or hall.
  const texts = ['ink', 'soft', 'line', 'red', 'green', 'yellow', 'gray'];
  const backgrounds = ['paper', 'paper-2', 'rug', 'desk', 'backwall', 'surface', 'red-bg'];
  for (const text of texts) for (const background of backgrounds) check(text, background, 4.5);
  check('on-alert', 'red', 4.5);
  // These marks carry information without text. wood-dark is the outline of the progress bar.
  for (const mark of ['accent', 'red', 'wood-dark']) check(mark, 'paper', 3);
  for (const background of ['paper-2', 'red-bg']) check('accent', background, 3);
  for (const dept of ['0', '1', '2', '3', '4', '5', '6', '7', '8', 'none']) check(`dept-${dept}`, 'paper-2', 3);
  assert.match(css, /progress \{[^}]*border: var\(--hair\) solid var\(--color-wood-dark\)/);
  assert.match(css, /\.desk:is\(\[aria-pressed="true"\], \[data-shown\]\) \{ outline: var\(--ring\) solid var\(--color-ink\); \}/);
});

test('the dog takes each color from a token in style.css', () => {
  assert.equal(dogCss.match(COLOR), null);
  // The whole text inside var(), so that a fallback such as a named color also fails.
  const used = [...dogCss.matchAll(/var\(([^)]*)\)/gi)].map((m) => m[1]);
  assert.ok(used.some((name) => name.startsWith('--color-dog-')), 'the dog uses color tokens');
  for (const name of used) {
    assert.match(name, /^--(c|color-dog-[\w-]+)$/);
    if (name !== '--c') assert.ok(css.includes(`${name}:`), `${name} is a token`);
  }
});

test('each token in style.css has a reader', () => {
  const defined = new Set([...css.matchAll(/(?<![\w-])(--[\w-]+)\s*:/g)].map((m) => m[1]));
  const readers = [...`${css}${dogCss}`.matchAll(/var\(\s*(--[\w-]+)/g), ...read('client.js').matchAll(/['"`](--[\w-]+)['"`]/g)];
  const used = new Set(readers.map((m) => m[1]));
  assert.deepEqual([...defined].filter((name) => !used.has(name)), []);
});

test('the side column is no wider than --side; the office heading is for screen readers only', () => {
  assert.match(css, /--side: 18\.75rem;/);
  assert.match(css, /\.rooms \{[^}]*grid-auto-columns: fit-content\(var\(--side\)\);/);
  assert.doesNotMatch(css, /\.shut h3 \{[^}]*width/);
  assert.match(page.shell, /<div class="floor"><h2 class="sr">Rooms<\/h2>/);
  assert.match(css, /\.sr \{[^}]*position: absolute;[^}]*clip-path: inset\(50%\);/);
});

test('with no data, the office frame does not show', () => {
  assert.match(css, /\.floor:not\(:has\(\[data-key\]\)\) \{ display: none; \}/);
  const floor = page.shell.split('class="floor"')[1].split('id="cards"')[0];
  assert.doesNotMatch(floor, /data-key/, 'the empty shell has no key in the frame');
});

test('a bottom sheet at the top of the window has round lower corners', () => {
  const sheet = css.search(/^\.card\[data-sheet\] \{/m);
  const top = css.search(/^\.card\[data-edge="top"\] \{ inset: 0 0 auto 0; border-radius: 0 0 var\(--radius\) var\(--radius\); \}/m);
  assert.ok(sheet >= 0 && top > sheet, 'the two rules have the same weight, so the top rule comes second');
  const script = read('client.js');
  const place = script.slice(script.indexOf('const place ='), script.indexOf('const draw ='));
  // place() removes the mark before each measure; only sheet() sets it, and no inline top does the work.
  assert.match(place, /card\.removeAttribute\('data-edge'\);[\s\S]*const sheet = [\s\S]*card\.dataset\.edge = 'top';/);
  assert.doesNotMatch(place, /style\.top = '0'/);
});
