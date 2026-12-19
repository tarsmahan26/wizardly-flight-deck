'use strict';
// Writes a wide set of key faces as SVG files, for checking them in other renderers.
//   node test/render/dump.js <out dir>

const fs = require('node:fs');
const path = require('node:path');
const { ShipSim, ACTIONS } = require('../lib/sim');
const { overTheWire, draw } = require('../lib/views');
const fields = require('../../src/fields');

const out = process.argv[2];
fs.mkdirSync(out, { recursive: true });

const scene = (setup) => {
  const sim = new ShipSim();
  if (setup) setup(sim);
  return overTheWire(sim.frame());
};
const frames = {
  parked: scene(),
  combat: scene((sim) => {
    Object.assign(sim.ship, { shields: 0.18, faces: [0.1, 0.5, 0, 0.3], health: 0.42, h2: 0.15, speed: 212, gear: 'RETRACTING' });
    sim.ship.boost = { engaged: true, output: 1, reserves: 0.35, critical: false };
    Object.assign(sim.ship.annunciators, { shld: 'MAJOR_ON', hit: 'MAJOR_ON', thr: 'MINOR_ON', misl: 'MINOR_FLASHING' });
    sim.player.crime = 2;
  }),
  quantum: scene((sim) => {
    sim.ship.quantum = { state: 'TRAVELING', spool: 1, calibration: 1, eta: 73.2, distance: 3.4e10, dest: 'Baijini Point' };
    sim.ship.mode = 'NAVIGATION';
  }),
  spooling: scene((sim) => {
    sim.ship.quantum = { state: 'IDLE', spool: 0.37, calibration: 0, dest: '' };
    sim.ship.mode = 'NAVIGATION';
  }),
  calibrating: scene((sim) => {
    sim.ship.quantum = { state: 'IDLE', spool: 1, calibration: 0.62, dest: 'Port Tressler Space Station' };
    sim.ship.mode = 'NAVIGATION';
  }),
  ready: scene((sim) => {
    sim.ship.quantum = { state: 'IDLE', spool: 1, calibration: 1, dest: 'ArcCorp' };
    sim.ship.mode = 'NAVIGATION';
  }),
  aligning: scene((sim) => {
    sim.ship.quantum = { state: 'ALIGNING', spool: 1, calibration: 1, dest: 'Seraphim Station' };
    sim.ship.mode = 'NAVIGATION';
  }),
  smp: scene((sim) => {
    sim.ship.mode = 'UNSPECIFIED';
    sim.ship.qt = undefined;
    sim.ship.shields = null;
  }),
};
const contract = { title: 'Escort Fuel Tank', objectives_completed: 1, objectives_total: 3, ends_at_unix_ms: frames.parked.header.game_time_unix_ms + 125000 };

let n = 0;
const put = (name, svg) => {
  fs.writeFileSync(path.join(out, `${name}.svg`), svg);
  n++;
};
const opts = {
  boost: [{}],
  status: Object.keys(fields.STATUS).map((field) => ({ field })),
  toggle: fields.TOGGLES.map((t) => ({ field: t.id })),
  quantum: [{ press: 'toggle' }],
  mode: [{ press: 'cycle' }],
  warnings: [{ lamp: 'all' }, { lamp: 'shld' }],
  readout: fields.READOUTS.map((r) => ({ field: r.id })),
  button: [{ gameAction: 'v_flightready' }, { gameAction: 'v_self_destruct' }, { gameAction: 'v_atc_request', label: 'Landing please' }],
  link: [{}],
};
for (const [type, list] of Object.entries(opts)) {
  for (const settings of list) {
    const tag = `${type}-${Object.values(settings).join('-') || 'default'}`;
    for (const [fname, frame] of Object.entries(frames)) put(`${tag}--${fname}`, draw(type, settings, { state: 'live', frame, contract, actions: ACTIONS }));
    put(`${tag}--stale`, draw(type, settings, { state: 'stale', frame: frames.parked, contract }));
    put(`${tag}--off`, draw(type, settings, { state: 'game-off' }));
  }
}
put('button-hold--confirming', draw('button', { gameAction: 'v_self_destruct' }, { state: 'live', frame: frames.parked, actions: ACTIONS }, { local: { holdingSince: Date.now() - 800 } }));
put('link--telemetry-off', draw('link', {}, { state: 'telemetry-off' }));
put('link--bad-pass', draw('link', {}, { state: 'bad-passphrase' }));
console.log(`wrote ${n} faces to ${out}`);
