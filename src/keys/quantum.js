'use strict';
// Quantum Drive: READY, spool and calibration while aligning, then the countdown and the
// distance left while travelling, and COOLDOWN after. A thin bar at the bottom shows quantum
// fuel. A press sends the action chosen in the settings (by default the quantum drive toggle).

const svg = require('../svg');
const fields = require('../fields');
const fmt = require('../format');
const { idle, border, tint } = require('./common');
const { C } = svg;

const PRESS_ACTIONS = {
  toggle: 'v_toggle_qdrive_engagement',
  mode: 'v_set_quantum_mode',
  none: '',
};

function fuelBar(view) {
  const qf = fields.STATUS.qt_fuel.get(view.frame);
  if (qf === undefined) return '';
  const color = qf <= 0.2 ? C.red : qf <= 0.5 ? C.amber : C.purple;
  return svg.bar(22, 133, 100, 5, qf, tint(view, color));
}

module.exports = {
  id: 'quantum',
  defaults: { press: 'toggle' },
  render(view) {
    if (!view.hasFrame) return idle(view, 'QUANTUM');
    if (!view.frame.vehicle) return idle(view, 'QUANTUM', { word: 'NO SHIP', color: C.dim });
    const q = fields.quantum(view.frame);
    if (!q) return idle(view, 'QUANTUM', { word: 'NO DRIVE', color: C.dim });

    const P = tint(view, C.purple);
    let body = svg.text(72, 30, 'QUANTUM', { size: 18, fill: C.label });
    let edge = border(view);
    const dest = q.destination ? svg.wrap(q.destination.toUpperCase(), 13, 1)[0] : '';

    switch (q.state) {
      case 'OFF':
        body += svg.text(72, 86, 'OFF', { size: 40, fill: C.dim });
        break;
      case 'IDLE':
        body += svg.text(72, 86, 'READY', { size: 36, fill: P });
        break;
      case 'ALIGNING': {
        const spooling = q.spool < 0.999;
        const ratio = spooling ? q.spool : q.calibration;
        const color = tint(view, spooling ? C.amber : C.cyan);
        body +=
          svg.text(72, 66, spooling ? 'SPOOL' : 'CALIBRATE', { size: 17, fill: color }) +
          svg.fitText(72, 100, fmt.percent(ratio), { max: 34, width: 110, fill: tint(view, C.text) }) +
          svg.bar(22, 110, 100, 8, ratio, color) +
          (dest ? svg.fitText(72, 129, dest, { max: 13, width: 116, fill: C.label }) : '');
        edge = color;
        break;
      }
      case 'TRAVELING': {
        const eta = Number.isFinite(q.eta) ? fmt.duration(q.eta) : 'JUMP';
        body +=
          svg.fitText(72, 78, eta, { max: 38, width: 118, fill: P }) +
          svg.fitText(72, 102, Number.isFinite(q.distance) ? fmt.distance(q.distance) : 'IN TRANSIT', { max: 18, width: 116, fill: tint(view, C.text) }) +
          (dest ? svg.fitText(72, 124, dest, { max: 13, width: 116, fill: C.label }) : '');
        edge = view.tick ? P : C.edge;
        break;
      }
      case 'COOLDOWN':
        body += svg.fitText(72, 84, 'COOLDOWN', { max: 26, width: 116, fill: tint(view, C.amber) });
        break;
      default:
        body += svg.text(72, 86, '\u2014', { size: 40, fill: C.faint });
    }
    body += fuelBar(view);
    return svg.key(body, { width: view.w, height: view.h, border: edge });
  },
  async keyUp(ctx) {
    const action = PRESS_ACTIONS[ctx.settings.press ?? 'toggle'];
    if (action) await ctx.trigger(action);
  },
};
