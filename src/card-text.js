// Pure helper for src/model.js: a text of an agent becomes one short line for a card.
export const LINE_BREAK = /[\r\n\u2028\u2029]/;
const CARD_TEXT = 160; // code points
const GRAPHEMES = new Intl.Segmenter('en', { granularity: 'grapheme' }); // a joined emoji is one part

const text = (v) => (typeof v === 'string' && v.trim() !== '' ? v : null);

// A code span, or a pair of ** or __ around words. A name such as a_b, 2*3 or __init__.py has no such pair.
const MARKS = /`([^`]*)`|(?<![\w*])(\*\*|__)(?=\S)(.+?)(?<=\S)\2(?![\w*]|\.\w)/g;
// A line with no Markdown marks: a heading mark at its start, pairs around words, and backticks.
export const noMarks = (line) => line.replace(/^#{1,6}\s+/, '')
  .replace(MARKS, (all, code, mark, words) => code ?? words).replace(/`/g, '');

// The first line of a text of an agent, at most 160 code points. It is outside text and can be private.
// `clean` runs before the cut, so the cut never leaves one half of a pair. It reads at most 10 times the cut,
// so a very long line costs little.
export function firstLine(value, clean = (line) => line) {
  const [first] = (text(value)?.trim() ?? '').split(LINE_BREAK);
  let line = '';
  let size = 0;
  for (const { segment } of GRAPHEMES.segment(clean(first.trim().slice(0, 10 * CARD_TEXT)).trim())) {
    size += [...segment].length;
    if (size > CARD_TEXT) break;
    line += segment;
  }
  return text(line);
}
