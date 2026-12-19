'use strict';
// Boost: follows the afterburner cycle. READY when full, SPOOL while output rises, BOOST while
// it burns (the ring shows the reserve draining), LOW when the reserve is critical, RECHARGE
// while it refills. Display only: the game does not let apps trigger boost.

const svg = require('../svg');
const fields = require('../fields');
const { idle, border, tint } = require('./common');
const { C } = svg;

const AT_REST = 0.01;
const FULL = 0.995;
const ORANGE = '#ff7a1a';

function phase(b) {
  if (!b) return 'none';
  const atRest = b.output <= AT_REST && !b.engaged;
  if (atRest) return b.reserves < FULL ? 'recharge' : 'ready';
  if (b.critical) return 'low';
  if (b.output >= 0.98) return 'boost';
  return 'spool';
}

const LOOK = {
  ready: { word: 'READY', color: C.green },
  spool: { word: 'SPOOL', color: C.amber },
  boost: { word: 'BOOSTING', color: ORANGE },
  low: { word: 'LOW', color: C.red },
  recharge: { word: 'RECHARGE', color: C.cyan },
};

module.exports = {
  id: 'boost',
  defaults: {},
  phase,
  render(view) {
    if (!view.hasFrame) return idle(view, 'BOOST');
    const b = fields.boost(view.frame);
    if (!b) return idle(view, 'BOOST', { word: fields.vehicle(view.frame) ? 'NO BOOST' : 'NO SHIP', color: C.dim });

    const p = phase(b);
    const look = LOOK[p];
    let color = look.color;
    if (p === 'low' && view.tick) color = '#7a1d1d';
    if (p === 'recharge' && view.tick) color = '#1f7fa6';
    color = tint(view, color);

    const shown = p === 'spool' ? b.output : b.reserves;
    const value = Number.isFinite(shown) ? `${Math.round(Math.max(0, Math.min(1, shown)) * 100)}%` : '\u2014';
    const body =
      svg.ring(72, 70, 50, shown, color, { width: 10 }) +
      svg.fitText(72, 84, value, { max: 36, width: 74, fill: tint(view, C.text) }) +
      svg.fitText(72, 104, look.word, { max: 13, width: 64, fill: color }) +
      svg.text(72, 131, 'BOOST', { size: 18, fill: C.label });
    return svg.key(body, { width: view.w, height: view.h, border: border(view, p === 'boost' || p === 'low' ? color : C.edge) });
  },
};
