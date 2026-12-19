'use strict';
// Quantum Drive: follows the jump the way the game runs it. In NAV mode the drive SPOOLS, then
// CALIBRATES once a destination is set, then it is READY to jump. ALIGNING once the jump
// starts, then the countdown and the distance left while travelling, and COOLDOWN after.
// Outside NAV mode it reads STANDBY. A thin bar at the bottom shows quantum fuel. A press sends
// the action chosen in the settings (by default the quantum drive engage toggle).

const svg = require('../svg');
const fields = require('../fields');
const fmt = require('../format');
const { idle, border, tint, own } = require('./common');
const { C } = svg;

const PRESS_ACTIONS = {
  toggle: 'v_toggle_qdrive_engagement',
  mode: 'v_set_quantum_mode',
  none: '',
};

const FULL = 0.999;
const NOT_NAV = { SCM: 'SCM', STEALTH: 'STEALTH', UNSPECIFIED: 'SMP' };

// The phase as the pilot sees it, from the drive state, the master mode, and whether the game
// gave an arrival time during this jump (when it goes away again, the jump is over).
function phase(q, mode, etaSeen) {
  switch (q.state) {
    case 'OFF':
      return { id: 'off' };
    case 'IDLE': {
      if (mode && NOT_NAV[mode.mode]) return { id: 'standby', mode: NOT_NAV[mode.mode] };
      if (q.spool <= 0 && q.calibration <= 0) return { id: 'idle' };
      if (q.spool < FULL) return { id: 'spooling', ratio: q.spool };
      if (q.calibration >= FULL) return { id: 'ready' };
      if (q.calibration > 0) return { id: 'calibrating', ratio: q.calibration };
      return { id: 'spooled' };
    }
    case 'ALIGNING':
      return { id: 'aligning' };
    case 'TRAVELING': {
      const eta = fmt.finite(q.eta) && q.eta >= 0 ? q.eta : undefined;
      const distance = fmt.finite(q.distance) && q.distance >= 0 ? q.distance : undefined;
      if ((eta === undefined && etaSeen) || (eta !== undefined && Math.ceil(eta) <= 0)) return { id: 'cooldown' };
      if (eta === undefined && distance === undefined) return { id: 'rampup' };
      return { id: 'travel', eta, distance };
    }
    case 'COOLDOWN':
      return { id: 'cooldown' };
    default:
      return { id: 'unknown' };
  }
}

function fuelBar(view) {
  const qf = fields.STATUS.qt_fuel.get(view.frame);
  if (qf === undefined) return '';
  const color = qf <= 0.2 ? C.red : qf <= 0.5 ? C.amber : C.purple;
  return svg.bar(22, 133, 100, 5, qf, tint(view, color));
}

// A big word with a small line under it.
function words(view, word, color, under, underColor = C.label) {
  return (
    svg.fitText(72, under ? 80 : 86, word, { max: 30, width: 118, fill: tint(view, color) }) +
    (under ? svg.fitText(72, 106, under, { max: 14, width: 116, fill: underColor }) : '')
  );
}

// A step that fills up: its name, the percentage and a bar.
function progress(view, word, color, ratio, dest) {
  const c = tint(view, color);
  return (
    svg.fitText(72, 60, word, { max: 17, width: 116, fill: c }) +
    svg.fitText(72, 94, fmt.percent(ratio), { max: 32, width: 110, fill: tint(view, C.text) }) +
    svg.bar(22, 104, 100, 7, ratio, c) +
    (dest ? svg.fitText(72, 125, dest, { max: 13, width: 116, fill: C.label }) : '')
  );
}

module.exports = {
  id: 'quantum',
  defaults: { press: 'toggle' },
  phase,
  render(view) {
    if (!view.hasFrame) return idle(view, 'QUANTUM');
    if (!fields.vehicle(view.frame)) return idle(view, 'QUANTUM', { word: 'NO SHIP', color: C.dim });
    const q = fields.quantum(view.frame);
    if (!q) return idle(view, 'QUANTUM', { word: 'NO DRIVE', color: C.dim });

    const p = phase(q, fields.masterMode(view.frame), !!view.qtEtaSeen);
    const P = C.purple;
    const dest = (q.destination && svg.wrap(q.destination.toUpperCase(), 13, 1)[0]) || '';
    let body = svg.text(72, 30, 'QUANTUM', { size: 18, fill: C.label });
    let edge = border(view);

    switch (p.id) {
      case 'off':
        body += svg.text(72, 86, 'OFF', { size: 40, fill: C.dim });
        break;
      case 'standby':
        body += words(view, 'STANDBY', C.label, `${p.mode} MODE`, C.dim);
        break;
      case 'idle':
        body += words(view, 'IDLE', P, dest || 'NO TARGET', C.dim);
        break;
      case 'spooling':
        body += progress(view, 'SPOOLING', C.amber, p.ratio, dest);
        edge = tint(view, C.amber);
        break;
      case 'calibrating':
        body += progress(view, 'CALIBRATING', C.cyan, p.ratio, dest);
        edge = tint(view, C.cyan);
        break;
      case 'spooled':
        body += words(view, 'SPOOLED', P, dest || 'SET DESTINATION', dest ? C.label : C.amber);
        break;
      case 'ready':
        body += words(view, 'READY', C.green, dest || 'TO JUMP');
        edge = tint(view, view.tick ? C.green : C.edge);
        break;
      case 'aligning':
        body += words(view, 'ALIGNING', C.amber, dest);
        edge = tint(view, C.amber);
        break;
      case 'rampup':
        body += words(view, 'RAMP UP', P, dest);
        edge = tint(view, view.tick ? P : C.edge);
        break;
      case 'travel': {
        const eta = p.eta !== undefined ? fmt.duration(p.eta) : 'IN TRANSIT';
        body +=
          svg.fitText(72, 76, eta, { max: 38, width: 118, fill: tint(view, P) }) +
          svg.fitText(72, 101, p.distance !== undefined ? fmt.distance(p.distance) : '', { max: 18, width: 116, fill: tint(view, C.text) }) +
          (dest ? svg.fitText(72, 123, dest, { max: 13, width: 116, fill: C.label }) : '');
        edge = tint(view, view.tick ? P : C.edge);
        break;
      }
      case 'cooldown':
        body += words(view, 'COOLDOWN', C.amber, 'DRIVE COOLING', C.dim);
        break;
      default:
        body += svg.text(72, 86, '\u2014', { size: 40, fill: C.faint });
    }
    body += fuelBar(view);
    return svg.key(body, { width: view.w, height: view.h, border: view.dead ? C.red : edge });
  },
  async keyUp(ctx) {
    const action = own(PRESS_ACTIONS, ctx.settings.press ?? 'toggle');
    if (action) await ctx.trigger(action);
  },
};
