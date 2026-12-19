'use strict';
// Leak check: the plugin's own telemetry link and key manager, in this process, measured after a
// full garbage collection. Part 1 feeds two hours of 20 Hz game frames (a ship whose values keep
// changing, deaths, contracts, mode changes) on a fake clock and draws a full M18 page as the
// plugin does. Part 2 makes the link reconnect to the fake game (in its own process) a thousand
// times. Objects on the heap must stay flat once warm, and compiled code is counted apart.
// Run it with Node's optimizing compiler off (npm run leak does): with it on, Node keeps a little
// new machine code as connections come and go (under 1 KB a reconnect, no plugin data), which
// blurs the numbers. The gRPC library also holds some memory for each connection on short
// timers, so the reconnect figures are taken after 35 s of quiet.
//   node --no-opt test/soak/leak.js

const v8 = require('node:v8');
const vm = require('node:vm');
const { Telemetry } = require('../../src/telemetry');
const { KeyManager } = require('../../src/keys');
const { ShipSim } = require('../lib/sim');
const { overTheWire } = require('../lib/views');
const { spawn } = require('node:child_process');
const path = require('node:path');

v8.setFlagsFromString('--expose_gc');
const gc = vm.runInNewContext('gc');
// Heap in use after a full collection: objects, and compiled code apart.
function heapMb() {
  gc();
  gc();
  let objects = 0;
  let code = 0;
  for (const s of v8.getHeapSpaceStatistics()) {
    if (s.space_name === 'read_only_space') continue;
    if (s.space_name.startsWith('code')) code += s.space_used_size / 1048576;
    else objects += s.space_used_size / 1048576;
  }
  return { objects, code };
}
const PREFIX = 'com.wizardlygaming.streamdock.flightdeck.';
const KEYS = [
  ['k-link', 'link', {}],
  ['k-boost', 'boost', {}],
  ['k-shields', 'status', { field: 'shields' }],
  ['k-hull', 'status', { field: 'hull' }],
  ['k-gear', 'toggle', { field: 'gear' }],
  ['k-lights', 'toggle', { field: 'lights' }],
  ['k-speed', 'readout', { field: 'speed' }],
  ['k-alt', 'readout', { field: 'alt' }],
  ['k-mtime', 'readout', { field: 'mission_time' }],
  ['k-qt', 'quantum', { press: 'toggle' }],
  ['k-mode', 'mode', { press: 'cycle' }],
  ['k-warn', 'warnings', { lamp: 'all' }],
  ['k-ready', 'button', { gameAction: 'v_flightready', label: '', holdMs: 0 }],
  ['k-uec', 'readout', { field: 'uec' }],
  ['k-crime', 'readout', { field: 'crimestat' }],
];
const MAX_GROWTH_MB = 1; // after warm-up

function wiggle(sim, t) {
  const s = sim.ship;
  s.speed = Math.max(0, 150 + 140 * Math.sin(t / 7) + Math.random() * 3);
  s.altitude = 2000 + 1500 * Math.sin(t / 11);
  s.shields = 0.5 + 0.5 * Math.sin(t / 13);
  s.health = 0.6 + 0.4 * Math.cos(t / 17);
  s.boost = t % 40 < 10 ? { engaged: true, output: 1, reserves: 1 - (t % 40) / 10, critical: t % 40 > 8 } : { engaged: false, output: 0, reserves: Math.min(1, ((t % 40) - 10) / 30), critical: false };
  s.annunciators.hit = t % 25 < 3 ? 'MAJOR_FLASHING' : 'OFF';
  if (t % 50 === 0) s.mode = s.mode === 'SCM' ? 'NAVIGATION' : 'SCM';
  if (t % 300 === 0) sim.player.crime = (sim.player.crime + 1) % 6;
  if (t % 600 === 0) {
    sim.player.contract.revision += 1;
    sim.player.contract.objectives_completed = (sim.player.contract.objectives_completed + 1) % 4;
  }
  if (t % 900 === 450) sim.die();
  if (t % 900 === 500) sim.respawn();
}

function report(name, points) {
  const growth = Math.max(...points.map((p) => p.mb.objects)) - points[0].mb.objects;
  const code = points[points.length - 1].mb.code - points[0].mb.code;
  console.log(`${name}: ${points.map((p) => `${p.label} ${p.mb.objects.toFixed(2)} MB (+${p.mb.code.toFixed(2)} MB code)`).join(', ')}`);
  const ok = growth <= MAX_GROWTH_MB;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: objects grew ${growth.toFixed(2)} MB after warm-up (limit ${MAX_GROWTH_MB} MB); compiled code ${code >= 0 ? '+' : ''}${code.toFixed(2)} MB`);
  return ok;
}

async function frames() {
  const realNow = Date.now;
  let clock = realNow();
  Date.now = () => clock;
  const host = { setImage() {}, setTitle() {}, showAlert() {}, showOk() {}, sendToPropertyInspector() {} };
  const telemetry = new Telemetry({ getConfig: () => ({}) });
  telemetry.setStatus('live');
  const km = new KeyManager({ host, telemetry });
  clearInterval(km.timer); // drawn below on the fake clock instead
  for (const [context, type, settings] of KEYS) km.appear({ context, action: PREFIX + type, payload: { settings } });
  const sim = new ShipSim();
  const points = [];
  const HOURS = 2;
  const total = HOURS * 3600 * 20;
  for (let i = 1; i <= total; i++) {
    clock += 50;
    if (i % 4 === 0) wiggle(sim, i / 4); // the ship changes 5 times a second, as in the soak
    telemetry.onFrame(overTheWire(sim.frame()));
    telemetry.checkStale();
    km.drawAll();
    if (i % (total / 6) === 0) points.push({ label: `${((i / total) * HOURS * 60).toFixed(0)} min`, mb: heapMb() });
  }
  Date.now = realNow;
  return report('frames (2 hours of game time)', points);
}

const sleep = (ms) => new Promise((r) => {
  setTimeout(r, ms);
});

// The fake game in a child process, so only the plugin's side is measured.
function startGameProcess(passphrase) {
  const code = `const { startMockGame } = require(${JSON.stringify(path.join(__dirname, '..', 'lib', 'mock-game'))});
    startMockGame({ passphrase: ${JSON.stringify(passphrase)} }).then((g) => {
      process.stdout.write('PORT ' + g.port + '\\n');
      setInterval(() => process.stdout.write('STREAMS ' + g.streamsOpened + '\\n'), 1000);
    });`;
  const child = spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  child.streams = 0;
  return new Promise((resolve) => {
    child.stdout.on('data', (d) => {
      const port = /PORT (\d+)/.exec(String(d));
      const streams = /STREAMS (\d+)/g;
      for (let m = streams.exec(String(d)); m; m = streams.exec(String(d))) child.streams = Number(m[1]);
      if (port) resolve({ child, port: Number(port[1]) });
    });
  });
}

async function reconnects() {
  const PASS = 'Leak-Pass_1';
  const game = await startGameProcess(PASS);
  const telemetry = new Telemetry({ getConfig: () => ({ port: game.port, passphrase: PASS }) });
  const host = { setImage() {}, setTitle() {}, showAlert() {}, showOk() {}, sendToPropertyInspector() {} };
  const km = new KeyManager({ host, telemetry });
  for (const [context, type, settings] of KEYS) km.appear({ context, action: PREFIX + type, payload: { settings } });
  telemetry.on('status', () => km.drawAll());
  const live = () => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`not live: ${JSON.stringify(telemetry.status)}`)), 10000);
    const check = () => {
      if (telemetry.status.state === 'live' && telemetry.frame) {
        clearTimeout(timer);
        telemetry.off('frame', check);
        resolve();
      }
    };
    telemetry.on('frame', check);
  });
  telemetry.start();
  const points = [];
  const CYCLES = 1000;
  const WARM = 200;
  for (let i = 1; i <= WARM + CYCLES; i++) {
    await live();
    telemetry.restart();
    if (i === WARM || i === WARM + CYCLES / 2 || i === WARM + CYCLES) {
      await live();
      await sleep(35000); // let the gRPC library's connection timers run out
      points.push({ label: `${i - WARM} reconnects`, mb: heapMb() });
    }
  }
  telemetry.stop();
  clearInterval(km.timer);
  await sleep(1500);
  console.log(`(the fake game saw ${game.child.streams} streams)`);
  game.child.kill();
  return report('reconnects', points);
}

(async () => {
  const a = await frames();
  const b = await reconnects();
  process.exit(a && b ? 0 : 1);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
