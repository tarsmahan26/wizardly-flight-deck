'use strict';
// Ship Toggle: shows a ship system's real state from the game (gear, lights, power, doors,
// flight assists...) and flips it when pressed. After a press the border glows amber until
// the game reports the change, for up to 3 seconds.

const svg = require('../svg');
const fields = require('../fields');
const { idle, border, tint } = require('./common');
const { C } = svg;

const WAIT_MS = 3000;

function words(spec, state) {
  if (state === 'on') return spec.on || 'ON';
  if (state === 'off') return spec.off || 'OFF';
  if (state === 'deploying') return 'MOVING';
  if (state === 'retracting') return 'MOVING';
  return '\u2014';
}

module.exports = {
  id: 'toggle',
  defaults: { field: 'gear' },
  render(view) {
    const spec = fields.findToggle(view.settings.field) || fields.findToggle('gear');
    if (!view.hasFrame) return idle(view, spec.label);

    const state = spec.state(view.frame);
    const moving = state === 'deploying' || state === 'retracting';
    const waiting = view.local.firedAt && view.now - view.local.firedAt < WAIT_MS && state === view.local.before;

    let lamp = C.faint;
    let wordColor = C.dim;
    if (state === 'on') {
      lamp = C.green;
      wordColor = '#04210f';
    } else if (state === 'off') {
      lamp = '#1a2631';
      wordColor = C.label;
    } else if (moving) {
      lamp = view.tick ? C.amber : '#6b4a10';
      wordColor = '#2a1a00';
    }
    lamp = tint(view, lamp);

    const word = words(spec, state);
    const arrow =
      state === 'deploying' ? svg.path('M 60 112 L 72 124 L 84 112', { stroke: C.amber, strokeWidth: 4 })
      : state === 'retracting' ? svg.path('M 60 124 L 72 112 L 84 124', { stroke: C.amber, strokeWidth: 4 })
      : '';
    const body =
      svg.fitText(72, 34, spec.label, { max: 20, width: 120, fill: C.label }) +
      svg.rect(18, 50, 108, 50, { fill: lamp, rx: 12, stroke: state === 'on' ? '#7dffb0' : C.edge, strokeWidth: 2 }) +
      svg.fitText(72, 84, word, { max: 28, width: 96, fill: tint(view, wordColor) }) +
      (arrow ||
        (view.live && !view.allowed(spec.action)
          ? svg.text(72, 126, 'NOT ALLOWED', { size: 13, fill: C.dim })
          : state === 'on' && spec.engaged && spec.engaged(view.frame) === false
            ? svg.text(72, 126, 'STANDBY', { size: 14, fill: tint(view, C.amber) })
            : svg.text(72, 126, state === 'unknown' ? (fields.vehicle(view.frame) ? 'NO DATA' : 'NO SHIP') : '', { size: 14, fill: C.dim })));
    const edge = waiting ? C.amber : border(view);
    return svg.key(body, { width: view.w, height: view.h, border: edge, borderWidth: waiting ? 4 : 2 });
  },
  async keyUp(ctx) {
    const spec = fields.findToggle(ctx.settings.field) || fields.findToggle('gear');
    const state = ctx.view.hasFrame ? spec.state(ctx.view.frame) : 'unknown';
    if (state === 'deploying' || state === 'retracting') return; // the game is still moving it
    ctx.local.before = state;
    ctx.local.firedAt = Date.now();
    const ok = await ctx.trigger(spec.action);
    if (ok !== true) ctx.local.firedAt = 0; // not sent, so nothing to wait for
  },
};
