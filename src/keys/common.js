'use strict';
// What every key shows when the game link is down, and other shared bits.

const svg = require('../svg');
const { C } = svg;

// The link states that mean "no fresh data", with the word a key shows for each.
const LINK_WORDS = {
  starting: { word: 'STARTING', color: C.dim },
  'game-off': { word: 'GAME OFF', color: C.dim },
  'telemetry-off': { word: 'TELEM OFF', color: C.amber },
  'no-passphrase': { word: 'PASSPHRASE', color: C.amber },
  'bad-passphrase': { word: 'PASSPHRASE', color: C.red },
  connecting: { word: 'LINKING', color: C.cyan },
  waiting: { word: 'LINKING', color: C.cyan },
  error: { word: 'LINK ERROR', color: C.red },
  preview: { word: '', color: C.dim }, // the default picture, before the plugin runs
};

function linkWord(view) {
  if (view.live) return null;
  if (view.stale) return { word: 'STALE', color: C.amber };
  return LINK_WORDS[view.link.state] || { word: 'OFFLINE', color: C.dim };
}

function border(view, fallback = C.edge) {
  if (view.dead) return C.red;
  return fallback;
}

// The face for a key with nothing live to show: its label, a dash and why.
function idle(view, label, reason) {
  const why = reason || linkWord(view) || { word: '', color: C.dim };
  const body =
    svg.fitText(72, 34, label, { max: 20, width: 120, fill: C.label }) +
    svg.text(72, 92, '\u2014', { size: 44, fill: C.faint }) +
    svg.fitText(72, 124, why.word, { max: 16, width: 120, fill: why.color });
  return svg.key(body, { width: view.w, height: view.h, border: border(view) });
}

// Values keep showing while stale, greyed.
const tint = (view, color) => (view.stale ? C.dim : color);

// A table entry by a name from the settings, never an inherited one like "constructor".
const own = (table, name) => (typeof name === 'string' && Object.prototype.hasOwnProperty.call(table, name) ? table[name] : undefined);

module.exports = { linkWord, idle, border, tint, own, LINK_WORDS };
