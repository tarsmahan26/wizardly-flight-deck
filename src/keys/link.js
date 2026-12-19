'use strict';
// Game Link: is the plugin talking to the game, and if not, why. Press it to retry right away
// (it also re-reads the passphrase from the game profile).

const svg = require('../svg');
const { C } = svg;
const { border } = require('./common');

const FACES = {
  starting: { title: 'STARTING', color: C.dim, hint: '' },
  'game-off': { title: 'GAME OFF', color: C.dim, hint: 'START STAR CITIZEN' },
  'telemetry-off': { title: 'TELEMETRY', color: C.amber, hint: 'TURN ON IN OPTIONS' },
  'no-passphrase': { title: 'PASSPHRASE', color: C.amber, hint: 'NOT FOUND' },
  'bad-passphrase': { title: 'PASSPHRASE', color: C.red, hint: 'WRONG ONE' },
  connecting: { title: 'LINKING', color: C.cyan, hint: '' },
  waiting: { title: 'LINKING', color: C.cyan, hint: 'GAME STARTING' },
  error: { title: 'LINK ERROR', color: C.red, hint: 'SEE LOG' },
  'not-the-game': { title: 'LINK ERROR', color: C.red, hint: 'PORT IN USE' }, // another app has the port
  stale: { title: 'STALE', color: C.amber, hint: 'NO DATA 5 S' },
  preview: { title: 'OFFLINE', color: C.dim, hint: '' },
};

function liveFace(view) {
  const fr = view.frame;
  const game = fr && fr.game;
  const state = game && typeof game.state === 'string' ? game.state.replace('GAME_STATE_', '') : '';
  let hint = 'IN GAME';
  if (state === 'FRONT_END') hint = 'MAIN MENU';
  else if (state === 'LOADING') hint = 'LOADING';
  else if (game && game.menu_open) hint = 'PAUSED';
  else if (fr && fr.vehicle && fr.vehicle.state && fr.vehicle.state.name) hint = fr.vehicle.state.name.toUpperCase();
  else if (fr && fr.actor) hint = 'ON FOOT';
  return { title: 'LINKED', color: C.green, hint };
}

module.exports = {
  id: 'link',
  defaults: {},
  render(view) {
    let state = view.stale ? 'stale' : view.link.state;
    if (state === 'error' && view.link.detail === 'not the game') state = 'not-the-game';
    const face = view.live ? liveFace(view) : FACES[state] || FACES.starting;
    let warning = '';
    if (view.live && view.actionsBlocked) warning = 'ACTIONS OFF';
    else if (view.live && view.actionCount === 0) warning = 'ACTIONS OFF';
    const hintLines = svg.wrap(face.hint, 14, 2);
    let body =
      svg.text(72, 28, 'GAME LINK', { size: 16, fill: C.label }) +
      svg.circle(72, 52, 9, { fill: face.color }) +
      svg.fitText(72, 88, face.title, { max: 24, width: 124, fill: face.color });
    hintLines.forEach((l, i) => {
      body += svg.fitText(72, 108 + i * 15, l, { max: 13, width: 124, fill: C.label });
    });
    if (warning) body += svg.text(72, 136, warning, { size: 11, fill: C.amber });
    return svg.key(body, { width: view.w, height: view.h, border: border(view, view.live ? C.edge : face.color) });
  },
  keyUp(ctx) {
    ctx.retryLink();
  },
};
