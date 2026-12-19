'use strict';
// Warning Lights: the ship's ten warning lamps on one key (PWR, WPN, THR, SHLD, COOL, QDRV,
// RADR, PROX, HIT, MISL), or one lamp large. Amber is a minor fault, red a major one, and a
// flashing lamp in the game flashes here too.

const svg = require('../svg');
const fields = require('../fields');
const { idle, border } = require('./common');
const { C } = svg;

function look(state, tick) {
  switch (state) {
    case 'NOMINAL': return { fill: '#0d2417', text: '#3fbf72', edge: '#1d4a30' };
    case 'OFF': return { fill: '#121a22', text: C.dim, edge: '#1e2a35' };
    case 'MINOR_ON': return { fill: C.amber, text: '#2a1a00', edge: C.amber };
    case 'MINOR_FLASHING': return tick ? { fill: '#3a2a08', text: C.amber, edge: C.amber } : { fill: C.amber, text: '#2a1a00', edge: C.amber };
    case 'MAJOR_ON': return { fill: C.red, text: '#ffffff', edge: C.red };
    case 'MAJOR_FLASHING': return tick ? { fill: '#3a0d0d', text: C.red, edge: C.red } : { fill: C.red, text: '#ffffff', edge: C.red };
    default: return { fill: '#0c131a', text: C.faint, edge: '#18232d' };
  }
}

const severity = (state) => ({ MAJOR_ON: 3, MAJOR_FLASHING: 3, MINOR_ON: 2, MINOR_FLASHING: 2 })[state] || 0;

const WORDS = { NOMINAL: 'OK', OFF: 'OFF', MINOR_ON: 'CAUTION', MINOR_FLASHING: 'CAUTION', MAJOR_ON: 'WARNING', MAJOR_FLASHING: 'WARNING' };

module.exports = {
  id: 'warnings',
  defaults: { lamp: 'all' },
  render(view) {
    const lampId = view.settings.lamp || 'all';
    const one = fields.LAMPS.find((l) => l.id === lampId);
    const label = one ? one.label : 'WARNINGS';
    if (!view.hasFrame) return idle(view, label);
    if (!fields.vehicle(view.frame)) return idle(view, label, { word: 'NO SHIP', color: C.dim });
    const tick = view.tick && !view.stale;

    if (one) {
      const state = fields.lampState(view.frame, one.id);
      const l = look(view.stale ? 'unknown' : state, tick);
      const body =
        svg.rect(14, 22, 116, 72, { fill: l.fill, stroke: l.edge, strokeWidth: 3, rx: 10 }) +
        svg.fitText(72, 70, one.label, { max: 34, width: 100, fill: l.text }) +
        svg.fitText(72, 122, WORDS[state] || '\u2014', { max: 17, width: 116, fill: severity(state) ? l.edge : C.label });
      return svg.key(body, { width: view.w, height: view.h, border: border(view, severity(state) ? l.edge : C.edge) });
    }

    let worst = 0;
    let body = '';
    const cols = 2;
    const w = 58;
    const h = 21;
    const gapX = 4;
    const gapY = 3;
    const x0 = 72 - w - gapX / 2;
    const y0 = 14;
    fields.LAMPS.forEach((lamp, i) => {
      const state = view.stale ? 'unknown' : fields.lampState(view.frame, lamp.id);
      worst = Math.max(worst, severity(state));
      const l = look(state, tick);
      const x = x0 + (i % cols) * (w + gapX);
      const y = y0 + Math.floor(i / cols) * (h + gapY);
      body += svg.rect(x, y, w, h, { fill: l.fill, stroke: l.edge, strokeWidth: 1.5, rx: 4 });
      body += svg.text(x + w / 2, y + 15.5, lamp.label, { size: 15, fill: l.text });
    });
    const edge = worst === 3 ? C.red : worst === 2 ? C.amber : C.edge;
    return svg.key(body, { width: view.w, height: view.h, border: border(view, edge) });
  },
};
