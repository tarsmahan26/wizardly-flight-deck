'use strict';
// Builds key views the way the key manager does, from a fake telemetry link, so key faces
// can be drawn in tests without a game.

const { KeyManager, TYPES } = require('../../src/keys');
const { packageDefinition } = require('../../src/telemetry');
const { gameShaped } = require('./wire');

const STREAM = packageDefinition['sc.game.telemetry.v1.GameTelemetryService'].TelemetryStream;

// What the plugin really receives: the frame encoded as the game encodes it (proto3 zeros
// left out) and decoded with the plugin's own options (enums as names, int64 as numbers).
function overTheWire(frame) {
  return STREAM.responseDeserialize(STREAM.responseSerialize(gameShaped(frame)));
}

function fakeTelemetry({ state = 'live', detail = '', frame = null, dead = false, contract = null, actions = null, actionsBlocked = false, qtEtaSeen = false, clockOffset = 0 } = {}) {
  return {
    status: { state, detail },
    frame,
    dead,
    contract,
    qt: { previous: null, etaSeen: qtEtaSeen },
    serverNow: (now = Date.now()) => now + clockOffset,
    actions: new Map((actions || []).map((a) => [a.action_name, { category: a.category, holdable: a.holdable }])),
    actionsBlocked,
    trigger: async () => ({ ok: true, status: 'OK' }),
    forgetPassphrase() {},
    kick() {},
  };
}

const nullHost = { setImage() {}, setTitle() {}, showAlert() {}, showOk() {}, sendToPropertyInspector() {} };

// Draws one key type with the given settings against a fake link; returns the SVG text.
function draw(type, settings, telemetryOpts, { local = {}, now = Date.now(), w = 144, h = 144 } = {}) {
  const km = new KeyManager({ host: nullHost, telemetry: fakeTelemetry(telemetryOpts) });
  const key = { context: 'ctx', action: `x.${type}`, type, settings: { ...TYPES[type].defaults, ...settings }, local, lastSvg: '', lastAt: 0, w, h };
  return TYPES[type].render(km.view(key, now));
}

module.exports = { overTheWire, fakeTelemetry, draw, nullHost };
