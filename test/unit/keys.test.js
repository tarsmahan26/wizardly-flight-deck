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
  assert.deepEqual(textsOf(draw('link', {}, { state: 'waiting', detail: 'No connection established. Last error: Protocol error' })), ['GAME LINK', 'LINKING', 'GAME STARTING']);
  assert.deepEqual(textsOf(draw('link', {}, { state: 'error', detail: 'not the game' })), ['GAME LINK', 'LINK ERROR', 'PORT IN USE']);
  assert.deepEqual(textsOf(draw('link', {}, { state: 'error', detail: 'INTERNAL' })), ['GAME LINK', 'LINK ERROR', 'SEE LOG']);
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
  assert.deepEqual(textsOf(draw('quantum', {}, { state: 'live', frame: SCENES.quantum, qtEtaSeen: true })), ['QUANTUM', '1:14', '34.00 Gm', 'BAIJINI POINT']);
  assert.deepEqual(textsOf(draw('quantum', {}, { state: 'live', frame: SCENES.aligning })), ['QUANTUM', 'ALIGNING', 'PORT TRESSLE\u2026']);
});

test('the quantum key follows the drive the way the game runs it', () => {
  const { phase } = TYPES.quantum;
  const nav = { mode: 'NAVIGATION', spooled: true };
  const q = (state, spool = 0, calibration = 0, more = {}) => ({ state, spool, calibration, ...more });
  assert.equal(phase(q('OFF'), nav).id, 'off');
  // Outside NAV mode the drive waits: SCM, stealth and SMP all read STANDBY.
  assert.deepEqual(phase(q('IDLE', 1, 1), { mode: 'SCM', spooled: true }), { id: 'standby', mode: 'SCM' });
  assert.deepEqual(phase(q('IDLE'), { mode: 'UNSPECIFIED', spooled: true }), { id: 'standby', mode: 'SMP' });
  assert.equal(phase(q('IDLE'), { mode: 'UNKNOWN', spooled: true }).id, 'idle');
  // In NAV mode: spool up, then a destination calibrates, then ready.
  assert.equal(phase(q('IDLE'), nav).id, 'idle');
  assert.deepEqual(phase(q('IDLE', 0.4), nav), { id: 'spooling', ratio: 0.4 });
  assert.equal(phase(q('IDLE', 0.4, 1), nav).id, 'spooling', 'never READY while still spooling');
  assert.equal(phase(q('IDLE', 1), nav).id, 'spooled');
  assert.deepEqual(phase(q('IDLE', 1, 0.5), nav), { id: 'calibrating', ratio: 0.5 });
  assert.equal(phase(q('IDLE', 1, 1), nav).id, 'ready');
  // The jump: aligning, a ramp-up before the first arrival time, the countdown, then cooldown.
  assert.equal(phase(q('ALIGNING', 1, 1), nav).id, 'aligning');
  assert.equal(phase(q('TRAVELING'), nav, false).id, 'rampup');
  assert.deepEqual(phase(q('TRAVELING', 0, 0, { eta: 12.2, distance: 5e8 }), nav, true), { id: 'travel', eta: 12.2, distance: 5e8 });
  assert.equal(phase(q('TRAVELING', 0, 0, { eta: 0, distance: 0 }), nav, true).id, 'cooldown');
  assert.equal(phase(q('TRAVELING'), nav, true).id, 'cooldown', 'the arrival time going away ends the jump');
  assert.equal(phase(q('COOLDOWN'), nav).id, 'cooldown');
  assert.equal(phase(q('UNKNOWN'), nav).id, 'unknown');
});

test('the quantum key faces read like the cockpit', () => {
  const face = (setup, opts = {}) => textsOf(draw('quantum', {}, { state: 'live', frame: frameOf(setup), ...opts }));
  assert.deepEqual(face((sim) => { sim.ship.mode = 'SCM'; }), ['QUANTUM', 'STANDBY', 'SCM MODE']);
  assert.deepEqual(face((sim) => { sim.ship.mode = 'NAVIGATION'; sim.ship.quantum.spool = 0.5; }), ['QUANTUM', 'SPOOLING', '50%']);
  assert.deepEqual(face((sim) => { sim.ship.mode = 'NAVIGATION'; sim.ship.quantum.spool = 1; }), ['QUANTUM', 'SPOOLED', 'SET DESTINATION']);
  assert.deepEqual(face((sim) => { Object.assign(sim.ship, { mode: 'NAVIGATION' }); Object.assign(sim.ship.quantum, { spool: 1, calibration: 1, dest: 'ArcCorp' }); }), ['QUANTUM', 'READY', 'ARCCORP']);
  assert.deepEqual(face((sim) => { sim.ship.quantum = { state: 'COOLDOWN', spool: 0, calibration: 0, dest: '' }; }), ['QUANTUM', 'COOLDOWN', 'DRIVE COOLING']);
  assert.deepEqual(face((sim) => { sim.ship.quantum = { state: 'OFF', spool: 0, calibration: 0, dest: '' }; }), ['QUANTUM', 'OFF']);
});

test('the mode key shows NAV, SCM and SMP, and a dash for a mode it does not know', () => {
  const face = (mode) => textsOf(draw('mode', {}, { state: 'live', frame: frameOf((sim) => { sim.ship.mode = mode; }) }));
  assert.deepEqual(face('NAVIGATION'), ['MODE', 'NAV', 'NAVIGATION']);
  assert.deepEqual(face('SCM'), ['MODE', 'SCM', 'COMBAT']);
  assert.deepEqual(face('UNSPECIFIED'), ['MODE', 'SMP', 'SMP MODE']);
  const odd = frameOf();
  odd.vehicle.state.master_mode.mode = 7;
  assert.deepEqual(textsOf(draw('mode', {}, { state: 'live', frame: odd })), ['MODE', '\u2014']);
});

test('the mission readouts use the latched contract and the game server clock', () => {
  const now = Date.now();
  const contract = { title: 'Escort Fuel Tank', objectives_completed: 1, objectives_total: 3, ends_at_unix_ms: now + 125000 };
  const at = { now };
  assert.deepEqual(textsOf(draw('readout', { field: 'mission' }, { state: 'live', frame: SCENES.parked, contract }, at)), ['MISSION', '1/3', 'ESCORT FUEL TANK']);
  assert.deepEqual(textsOf(draw('readout', { field: 'mission_time' }, { state: 'live', frame: SCENES.parked, contract }, at)), ['TIME LEFT', '2:05', 'ESCORT FUEL TANK']);
  // This PC's clock is a minute behind the game's servers: the minute is gone already.
  assert.deepEqual(textsOf(draw('readout', { field: 'mission_time' }, { state: 'live', frame: SCENES.parked, contract, clockOffset: 60000 }, at)), ['TIME LEFT', '1:05', 'ESCORT FUEL TANK']);
  assert.deepEqual(textsOf(draw('readout', { field: 'mission' }, { state: 'live', frame: SCENES.parked, contract: null }, at)), ['MISSION', '\u2014', 'NO MISSION']);
});

test('a readout says why its value is missing', () => {
  const face = (field, frame) => textsOf(draw('readout', { field }, { state: 'live', frame }));
  assert.deepEqual(face('qt_fuel', frameOf((sim) => { sim.ship.qt = undefined; })), ['QT FUEL', '\u2014', 'NO QT TANK']);
  assert.deepEqual(face('qt_fuel', SCENES.onFoot), ['QT FUEL', '\u2014', 'NO SHIP']);
  assert.deepEqual(face('shields', frameOf((sim) => { sim.ship.shields = null; })).slice(-1), ['NO SHIELDS']);
  const noNetwork = frameOf();
  delete noNetwork.game.debug.network;
  assert.deepEqual(face('ping', noNetwork), ['PING', '\u2014', 'NO DATA']);
  assert.deepEqual(face('uec', SCENES.menu), ['aUEC', '\u2014', 'NO PLAYER']);
  assert.deepEqual(face('speed', frameOf((sim) => { sim.ship.speed = 216; })), ['SPEED', '778', 'km/h']);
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
