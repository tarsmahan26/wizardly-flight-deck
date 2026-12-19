'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ShipSim, ACTIONS } = require('../lib/sim');
const { overTheWire, draw } = require('../lib/views');
const { lint } = require('../lib/svglint');
const { textsOf } = require('../lib/mock-host');
const fields = require('../../src/fields');
const { TYPES } = require('../../src/keys');
const boostKey = require('../../src/keys/boost');

const LINK_STATES = ['starting', 'game-off', 'telemetry-off', 'no-passphrase', 'bad-passphrase', 'connecting', 'waiting', 'error', 'preview', 'something-new'];

function frameOf(setup) {
  const sim = new ShipSim();
  if (setup) setup(sim);
  return overTheWire(sim.frame());
}

// Every setting each key type offers.
const OPTIONS = {
  boost: [{}],
  status: Object.keys(fields.STATUS).map((field) => ({ field })),
  toggle: fields.TOGGLES.map((t) => ({ field: t.id })),
  quantum: ['toggle', 'mode', 'none'].map((press) => ({ press })),
  mode: ['cycle', 'nav', 'scm', 'none'].map((press) => ({ press })),
  warnings: [{ lamp: 'all' }, ...fields.LAMPS.map((l) => ({ lamp: l.id }))],
  readout: fields.READOUTS.map((r) => ({ field: r.id })),
  button: [{ gameAction: 'v_flightready' }, { gameAction: 'v_self_destruct' }, { gameAction: 'v_invoke_ping', holdMs: 2000 }, { gameAction: 'v_atc_request', label: 'Landing please' }, { gameAction: '' }],
  link: [{}],
};

const SCENES = {
  parked: frameOf(),
  combat: frameOf((sim) => {
    Object.assign(sim.ship, { shields: 0.18, faces: [0.1, 0.5, 0, 0.3], health: 0.42, h2: 0.15, qt: 0.4, speed: 212, mode: 'SCM', landed: false, gear: 'RETRACTED' });
    sim.ship.boost = { engaged: true, output: 1, reserves: 0.35, critical: false };
    Object.assign(sim.ship.annunciators, { shld: 'MAJOR_FLASHING', hit: 'MAJOR_ON', thr: 'MINOR_ON', misl: 'MINOR_FLASHING' });
    sim.player.crime = 2;
    sim.player.armistice = false;
  }),
  quantum: frameOf((sim) => {
    sim.ship.quantum = { state: 'TRAVELING', spool: 1, calibration: 1, eta: 73.2, distance: 3.4e10, dest: 'Baijini Point' };
    sim.ship.mode = 'NAVIGATION';
  }),
  aligning: frameOf((sim) => {
    sim.ship.quantum = { state: 'ALIGNING', spool: 0.4, calibration: 0, dest: 'Port Tressler Space Station' };
    sim.ship.modeSpoolUntil = 1e12;
  }),
  onFoot: frameOf((sim) => {
    sim.inShip = false;
  }),
  menu: frameOf((sim) => {
    sim.inGame = false;
  }),
  bare: overTheWire({ header: { sequence: 1 }, game: { state: 'GAME_STATE_LOADING' } }),
};

test('every key face, in every state, is drawable by SVG Tiny', () => {
  let count = 0;
  for (const [type, options] of Object.entries(OPTIONS)) {
    for (const settings of options) {
      const variants = [];
      for (const state of LINK_STATES) variants.push({ state });
      for (const [name, frame] of Object.entries(SCENES)) {
        variants.push({ name, state: 'live', frame, actions: ACTIONS });
        variants.push({ name: `${name} stale`, state: 'stale', frame });
        variants.push({ name: `${name} dead`, state: 'live', frame, dead: true });
        variants.push({ name: `${name} blocked`, state: 'live', frame, actionsBlocked: true, actions: [] });
      }
      for (const v of variants) {
        for (const tick of [0, 500]) {
          for (const local of [{}, { firedAt: Date.now(), before: 'off' }, { holdingSince: Date.now() - 700 }, { okUntil: Date.now() + 500 }, { failUntil: Date.now() + 500, failWord: 'NOT NOW' }]) {
            const svgText = draw(type, settings, { ...v, contract: v.frame && v.frame.actor ? { title: 'Escort Fuel Tank', objectives_completed: 1, objectives_total: 3, ends_at_unix_ms: Date.now() + 90e3 } : null }, { local, now: Date.now() + tick });
            const problems = lint(svgText);
            assert.deepEqual(problems, [], `${type} ${JSON.stringify(settings)} ${v.name || v.state}: ${problems.join('; ')}`);
            count++;
          }
        }
      }
    }
  }
  assert.ok(count > 5000, `drew ${count} faces`);
});

test('keys draw at the size VSD Craft asks for', () => {
  const svgText = draw('boost', {}, { state: 'live', frame: SCENES.parked }, { w: 96, h: 96 });
  assert.match(svgText, /width="96" height="96" viewBox="0 0 144 144"/);
});

test('the boost key follows the afterburner cycle', () => {
  const p = (engaged, output, reserves, critical = false) => boostKey.phase({ engaged, output, reserves, critical });
  assert.equal(p(false, 0, 1), 'ready');
  assert.equal(p(true, 0.4, 1), 'spool');
  assert.equal(p(true, 1, 0.6), 'boost');
  assert.equal(p(true, 1, 0.1, true), 'low');
  assert.equal(p(false, 0, 0.5), 'recharge');
  const faceOf = (b) => textsOf(draw('boost', {}, { state: 'live', frame: frameOf((sim) => { sim.ship.boost = b; }) }));
  assert.deepEqual(faceOf({ engaged: false, output: 0, reserves: 1, critical: false }), ['100%', 'READY', 'BOOST']);
  assert.deepEqual(faceOf({ engaged: true, output: 1, reserves: 0.35, critical: false }), ['35%', 'BOOSTING', 'BOOST']);
  assert.deepEqual(faceOf({ engaged: true, output: 0.5, reserves: 1, critical: false }), ['50%', 'SPOOL', 'BOOST']);
});

test('faces say why there is nothing to show', () => {
  assert.deepEqual(textsOf(draw('boost', {}, { state: 'game-off' })), ['BOOST', '\u2014', 'GAME OFF']);
  assert.deepEqual(textsOf(draw('boost', {}, { state: 'live', frame: SCENES.onFoot })), ['BOOST', '\u2014', 'NO SHIP']);
  assert.deepEqual(textsOf(draw('readout', { field: 'fps' }, { state: 'live', frame: overTheWire({ header: { sequence: 1 }, game: { state: 'GAME_STATE_IN_GAME' } }) })), ['FPS', '\u2014', 'DEBUG OFF']);
  assert.deepEqual(textsOf(draw('link', {}, { state: 'telemetry-off' })), ['GAME LINK', 'TELEMETRY', 'TURN ON IN', 'OPTIONS']);
  assert.deepEqual(textsOf(draw('link', {}, { state: 'preview' })), ['GAME LINK', 'OFFLINE']);
});

test('the default key pictures carry no link words', () => {
  for (const [id, mod] of Object.entries(TYPES)) {
    const t = textsOf(draw(id, mod.defaults, { state: 'preview' }));
    for (const word of ['STARTING', 'GAME OFF', 'LINKING']) assert.ok(!t.includes(word), `${id} default shows ${word}`);
  }
});

test('the status key warns when low and shows shield faces', () => {
  const t = textsOf(draw('status', { field: 'shields' }, { state: 'live', frame: SCENES.combat }));
  assert.deepEqual(t, ['18%', 'SHIELDS']);
  const svgText = draw('status', { field: 'hull' }, { state: 'live', frame: SCENES.combat });
  assert.ok(svgText.includes('rgb(255,180,42)'), 'hull at 42% is amber');
});

test('the quantum key counts down the jump', () => {
  assert.deepEqual(textsOf(draw('quantum', {}, { state: 'live', frame: SCENES.quantum })), ['QUANTUM', '1:14', '34.00 Gm', 'BAIJINI POINT']);
  assert.deepEqual(textsOf(draw('quantum', {}, { state: 'live', frame: SCENES.aligning })), ['QUANTUM', 'SPOOL', '40%', 'PORT TRESSLE\u2026']);
});

test('the mission readouts use the latched contract', () => {
  const contract = { title: 'Escort Fuel Tank', objectives_completed: 1, objectives_total: 3, ends_at_unix_ms: SCENES.parked.header.game_time_unix_ms + 125000 };
  assert.deepEqual(textsOf(draw('readout', { field: 'mission' }, { state: 'live', frame: SCENES.parked, contract })), ['MISSION', '1/3', 'ESCORT FUEL TANK']);
  assert.deepEqual(textsOf(draw('readout', { field: 'mission_time' }, { state: 'live', frame: SCENES.parked, contract })), ['TIME LEFT', '2:05', 'ESCORT FUEL TANK']);
  assert.deepEqual(textsOf(draw('readout', { field: 'mission' }, { state: 'live', frame: SCENES.parked, contract: null })), ['MISSION', '\u2014', 'NO MISSION']);
});

test('a switch that is on but paused by the game says STANDBY', () => {
  const frame = frameOf((sim) => {
    sim.ship.ifcs.ifcs_g_safe = { enabled: true, active: false };
  });
  assert.deepEqual(textsOf(draw('toggle', { field: 'gsafe' }, { state: 'live', frame })), ['G-SAFE', 'ON', 'STANDBY']);
});

test('game actions the game does not list say NOT ALLOWED', () => {
  const t = textsOf(draw('button', { gameAction: 'v_eject' }, { state: 'live', frame: SCENES.parked, actions: ACTIONS }));
  assert.deepEqual(t, ['EJECT', 'NOT ALLOWED']);
});
