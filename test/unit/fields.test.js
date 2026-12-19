'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ShipSim } = require('../lib/sim');
const { checkFrame } = require('../lib/schema');
const { overTheWire } = require('../lib/views');
const fields = require('../../src/fields');

function liveFrame(setup) {
  const sim = new ShipSim();
  if (setup) setup(sim);
  const raw = sim.frame();
  checkFrame(raw);
  return overTheWire(raw);
}

test('the simulated frames use only real schema field names', () => {
  const sim = new ShipSim();
  for (let i = 0; i < 3; i++) checkFrame(sim.frame());
  sim.inShip = false;
  checkFrame(sim.frame());
  sim.inGame = false;
  checkFrame(sim.frame());
});

test('the schema checker catches a wrong field name', () => {
  const sim = new ShipSim();
  const f = sim.frame();
  f.vehicle.state.flight.instruments.boost.reserve = 1; // real name is reserves
  assert.throws(() => checkFrame(f), /no such field/);
});

test('every readout has a value in a full frame', () => {
  const fr = liveFrame();
  for (const r of fields.READOUTS) {
    if (r.needs === 'contract') continue;
    const v = r.get(fr);
    assert.notEqual(v, undefined, `${r.id} read nothing`);
    const text = r.text(v);
    assert.equal(typeof text, 'string', `${r.id} text`);
    assert.ok(text.length > 0, `${r.id} text is empty`);
  }
});

test('readouts format like the game shows them', () => {
  const fr = liveFrame((sim) => {
    sim.ship.speed = 1234.4;
    sim.ship.heading = 359.7;
    sim.ship.altitude = 2e7;
  });
  const val = (id) => fields.findReadout(id).text(fields.findReadout(id).get(fr));
  assert.equal(val('speed'), '4444'); // km/h, as the cockpit HUD shows it
  assert.equal(val('speed_ms'), '1234');
  assert.equal(val('heading'), '000');
  assert.equal(val('alt'), 'SPACE');
  assert.equal(val('shields'), '100%');
  assert.equal(val('uec'), '5.80M');
  assert.equal(val('location'), 'Lorville');
  assert.equal(val('system'), 'Stanton');
  assert.equal(val('jurisdiction'), 'Hurston Dynamics');
  assert.equal(val('armistice'), 'ARMISTICE');
  assert.equal(val('decoys'), '24');
  assert.equal(val('noise'), '8');
  assert.equal(val('weapons_ready'), '2/3');
  assert.equal(val('ping'), '41');
  assert.equal(val('shard'), 'USE1C-042');
});

test('zero values that proto3 drops still read as zero', () => {
  const fr = liveFrame((sim) => {
    sim.ship.speed = 0;
    sim.ship.h2 = 0;
    sim.ship.shields = 0;
    sim.player.crime = 0;
    sim.player.uec = 0;
  });
  assert.equal(fields.findReadout('speed').get(fr), 0);
  assert.equal(fields.findReadout('h2_fuel').get(fr), 0);
  assert.equal(fields.STATUS.shields.get(fr), 0);
  assert.equal(fields.findReadout('crimestat').get(fr), 0);
  assert.equal(fields.findReadout('uec').get(fr), 0);
  // A balance of exactly 0 is the game not having sent it yet, never "0 aUEC".
  assert.equal(fields.findReadout('uec').text(0), '\u2014');
});

test('altitude reads SPACE away from planets, where the game leaves it unset', () => {
  const fr = liveFrame((sim) => {
    sim.ship.altitude = undefined;
  });
  const alt = fields.findReadout('alt');
  assert.equal(alt.text(alt.get(fr)), 'SPACE');
  const ground = liveFrame((sim) => {
    sim.ship.altitude = 0; // sea level is a real reading, kept by the optional field
  });
  assert.equal(alt.text(alt.get(ground)), '0');
});

test('an optional value at zero is still a reading, not a missing one', () => {
  const fr = liveFrame((sim) => {
    sim.ship.qt = 0;
    sim.ship.health = 0;
  });
  assert.equal(fields.findReadout('qt_fuel').get(fr), 0);
  assert.equal(fields.STATUS.hull.get(fr), 0);
  const none = liveFrame((sim) => {
    sim.ship.qt = undefined; // a ship with no quantum fuel tank
  });
  assert.equal(fields.findReadout('qt_fuel').get(none), undefined);
});

test('a state number newer than this plugin reads UNKNOWN, never a real state', () => {
  const fr = liveFrame();
  fr.vehicle.state.master_mode.mode = 7;
  assert.equal(fields.masterMode(fr).mode, 'UNKNOWN');
  fr.vehicle.state.quantum_travel.state = 9;
  assert.equal(fields.quantum(fr).state, 'UNKNOWN');
});

test('SMP mode, which the game sends as the zero value, reads as its own mode', () => {
  const fr = liveFrame((sim) => {
    sim.ship.mode = 'UNSPECIFIED';
  });
  assert.deepEqual(fields.masterMode(fr), { mode: 'UNSPECIFIED', spooled: true });
});

test('every toggle reads a real state from a full frame', () => {
  const fr = liveFrame();
  for (const t of fields.TOGGLES) {
    if (t.id === 'vtol') continue; // the Perseus has no VTOL
    const s = t.state(fr);
    assert.ok(['on', 'off', 'deploying', 'retracting'].includes(s), `${t.id} read ${s}`);
  }
  assert.equal(fields.findToggle('vtol').state(fr), 'unknown');
});

test('toggles follow the game, including the inverted ones', () => {
  const sim = new ShipSim();
  const read = (id) => fields.findToggle(id).state(overTheWire(sim.frame()));
  assert.equal(read('gear'), 'on');
  sim.apply('v_toggle_landing_system');
  assert.equal(read('gear'), 'retracting');
  sim.tick(2000);
  assert.equal(read('gear'), 'off');
  assert.equal(read('decoupled'), 'off');
  sim.apply('v_ifcs_vector_decoupling_toggle');
  assert.equal(read('decoupled'), 'on');
  assert.equal(read('gimbals'), 'on');
  sim.apply('v_weapon_gimbals_state_toggle');
  assert.equal(read('gimbals'), 'off');
  assert.equal(read('door_locks'), 'on');
  sim.apply('v_toggle_all_doorlocks');
  assert.equal(read('door_locks'), 'off');
  assert.equal(read('power_all'), 'on');
  sim.apply('v_power_toggle_weapons');
  assert.equal(read('power_all'), 'off');
  assert.equal(read('power_weapons'), 'off');
  assert.equal(read('cruise'), 'off');
  sim.apply('v_ifcs_throttle_swap_mode');
  assert.equal(read('cruise'), 'on');
});

test('a setting that is on but not in effect reads as standby', () => {
  const fr = liveFrame((sim) => {
    sim.ship.ifcs.ifcs_g_safe = { enabled: true, active: false };
  });
  const t = fields.findToggle('gsafe');
  assert.equal(t.state(fr), 'on');
  assert.equal(t.engaged(fr), false);
});

test('a setting the game leaves out reads unknown, not off', () => {
  const fr = liveFrame();
  delete fr.vehicle.state.flight.settings.ifcs_g_safe;
  assert.equal(fields.findToggle('gsafe').state(fr), 'unknown');
  const off = liveFrame((sim) => {
    sim.ship.ifcs.ifcs_g_safe = { enabled: false, active: false }; // sent as an empty message
  });
  assert.equal(fields.findToggle('gsafe').state(off), 'off');
});

test('toggles without a ship read unknown', () => {
  const fr = liveFrame((sim) => {
    sim.inShip = false;
  });
  for (const t of fields.TOGGLES) assert.equal(t.state(fr), 'unknown', t.id);
});

test('warning lamps, master mode, quantum and boost read from the frame', () => {
  const fr = liveFrame((sim) => {
    sim.ship.annunciators.shld = 'MAJOR_FLASHING';
    sim.ship.mode = 'NAVIGATION';
    sim.ship.modeSpoolUntil = 99999;
    sim.ship.quantum = { state: 'TRAVELING', spool: 1, calibration: 1, eta: 42.5, distance: 1.2e9, dest: 'ArcCorp' };
    sim.ship.boost = { engaged: true, output: 0.5, reserves: 0.7, critical: false };
  });
  assert.equal(fields.lampState(fr, 'shld'), 'MAJOR_FLASHING');
  assert.equal(fields.lampState(fr, 'pwr'), 'NOMINAL');
  assert.deepEqual(fields.masterMode(fr), { mode: 'NAVIGATION', spooled: false });
  const q = fields.quantum(fr);
  assert.equal(q.state, 'TRAVELING');
  assert.equal(q.destination, 'ArcCorp');
  assert.equal(Math.round(q.eta * 10) / 10, 42.5);
  assert.equal(q.distance, 1.2e9);
  const b = fields.boost(fr);
  assert.equal(b.engaged, true);
  assert.ok(Math.abs(b.reserves - 0.7) < 1e-6);
});
