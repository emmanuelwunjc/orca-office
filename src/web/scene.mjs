// The place without the figure: chair, things on the desk, desk top, keyboard. The figure comes from dog.mjs.
import { dog } from './dog.mjs';

const line = (d, cls) => `<path class="${cls}" d="${d}"/>`;
const chair = `<g>${line('M76 40Q100 30 124 40L120 106H80Z', 'chair')}</g>`;
const desk = line('M2 109H198', 'desktop');
const things = (on) => `<rect class="monitor" x="146" y="62" width="44" height="32" rx="4"/>${line('M168 94V104M154 105H182', 'stand')}`
  + (on ? line('M154 71H178M154 78H170M154 85H182', 'code') : '')
  + `${line('M13 92H27V105H13Z', 'mug')}${line('M27 95Q35 96 27 102', 'stand')}${line('M38 105L42 99H64L60 105Z', 'paper')}`
  + line('M20 92V60L36 50M30 46L44 58', 'lamp');
const keys = (state) => (['green', 'red', 'yellow'].includes(state) ? line('M66 108H134', 'keys') : '');

export const scene = (state) => `<svg class="scene ${state}" viewBox="0 0 200 112" preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false">`
  + `${chair}${things(state === 'green' || state === 'red')}${desk}${keys(state)}${dog(state)}</svg>`;
