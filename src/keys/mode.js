'use strict';
// Master Mode: NAV, SCM or SMP, amber while the ship spools into the new mode. A press cycles the
// mode, or sets NAV or SCM, as chosen in the settings.

const svg = require('../svg');
const fields = require('../fields');
const { idle, border, tint, own } = require('./common');
const { C } = svg;

const PRESS_ACTIONS = {
  cycle: 'v_master_mode_cycle',
  nav: 'v_master_mode_set_nav',
  scm: 'v_master_mode_set_scm',
  none: '',
};

const MODES = {
  NAVIGATION: { word: 'NAV', color: C.cyan, sub: 'NAVIGATION' },
  SCM: { word: 'SCM', color: C.green, sub: 'COMBAT' },
  STEALTH: { word: 'STEALTH', color: C.purple, sub: 'STEALTH' },
  UNSPECIFIED: { word: 'SMP', color: C.purple, sub: 'SMP MODE' }, // the game sends SMP as its zero value
};

module.exports = {
  id: 'mode',
  defaults: { press: 'cycle' },
  render(view) {
    if (!view.hasFrame) return idle(view, 'MODE');
    if (!fields.vehicle(view.frame)) return idle(view, 'MODE', { word: 'NO SHIP', color: C.dim });
    const m = fields.masterMode(view.frame);
    if (!m) return idle(view, 'MODE', { word: 'NO MODES', color: C.dim });
    const look = MODES[m.mode] || { word: '\u2014', color: C.dim, sub: '' };
    const spooling = !m.spooled;
    const color = tint(view, spooling ? (view.tick ? C.amber : '#6b4a10') : look.color);
    const body =
      svg.text(72, 30, 'MODE', { size: 18, fill: C.label }) +
      svg.fitText(72, 88, look.word, { max: 46, width: 120, fill: color }) +
      (spooling || look.sub ? svg.fitText(72, 124, spooling ? 'SPOOLING' : look.sub, { max: 15, width: 116, fill: spooling ? color : C.label }) : '');
    return svg.key(body, { width: view.w, height: view.h, border: border(view, spooling ? color : C.edge) });
  },
  async keyUp(ctx) {
    const action = own(PRESS_ACTIONS, ctx.settings.press ?? 'cycle');
    if (action) await ctx.trigger(action);
  },
};
