// Hunter's pixel body, drawn as SVG rectangles on a 14 × 9 grid.
// Props (magnifier, pencil, sparkles) are shown or hidden by CSS state classes.

const BODY = [
  [2, 0, 10, 3], // head
  [0, 3, 14, 2], // arms
  [2, 5, 10, 2], // belly
];
const LEGS_A = [[3, 7, 1, 2], [8, 7, 1, 2]];
const LEGS_B = [[5, 7, 1, 2], [10, 7, 1, 2]];
const EYES = [[4, 1, 1, 1], [9, 1, 1, 1]];

const rects = (list, cls = '') =>
  list.map(([x, y, w, h]) => `<rect class="${cls}" x="${x}" y="${y}" width="${w}" height="${h}"/>`).join('');

export function hunterSvg({ props = true } = {}) {
  return `
<svg class="hunter-svg" viewBox="-4 -5 24 15" shape-rendering="crispEdges" aria-label="Hunter">
  ${props ? `
  <g class="prop magnifier">
    <rect x="15" y="0" width="3" height="1"/><rect x="14" y="1" width="1" height="2"/>
    <rect x="18" y="1" width="1" height="2"/><rect x="15" y="3" width="3" height="1"/>
    <rect class="glass" x="15" y="1" width="3" height="2"/>
    <rect x="14" y="4" width="1" height="1"/><rect x="13" y="5" width="1" height="1"/>
  </g>
  <g class="prop pencil">
    <rect class="paper" x="-4" y="2" width="4" height="5"/>
    <rect class="line" x="-3" y="3" width="2" height="0.5"/>
    <rect class="line" x="-3" y="4.2" width="2" height="0.5"/>
    <rect class="line" x="-3" y="5.4" width="1.4" height="0.5"/>
    <rect class="wood" x="14" y="-1" width="1" height="4"/>
    <rect class="tip" x="14" y="3" width="1" height="1"/>
  </g>
  <g class="prop sparkles">
    <rect x="-2" y="-4" width="1" height="1"/><rect x="16" y="-3" width="1" height="1"/>
    <rect x="1" y="-5" width="1" height="1"/><rect x="12" y="-5" width="1" height="1"/>
  </g>` : ''}
  <g class="body">${rects(BODY)}</g>
  <g class="legs legs-a">${rects(LEGS_A)}</g>
  <g class="legs legs-b">${rects(LEGS_B)}</g>
  <g class="eyes">${rects(EYES)}</g>
</svg>`;
}

const STATES = ['idle', 'searching', 'writing', 'done', 'error', 'sleep', 'listening', 'talking'];

export function setState(el, state) {
  el.classList.remove(...STATES);
  // Restart CSS animations when re-entering a state.
  void el.offsetWidth;
  el.classList.add(state);
}
