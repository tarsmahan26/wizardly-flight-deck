'use strict';
// Soak: the built plugin with 15 keys (a full Stream Dock M18) linked to a fake game whose values
// keep changing, for a long run. The game drops and comes back every minute, and keys get
// pressed. It samples the plugin's memory, open handles, CPU use, redraw rate and how quickly a
// change in the game reaches a key. Run `npm run build` first; Linux only (reads /proc).
//   node test/soak/soak.js [minutes=10]

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { MockHost, sleep } = require('../lib/mock-host');
const { startMockGame } = require('../lib/mock-game');
const { ShipSim } = require('../lib/sim');
const { lint } = require('../lib/svglint');

const ROOT = path.resolve(__dirname, '..', '..');
const ENTRY = path.join(ROOT, 'build', 'com.wizardlygaming.streamdock.flightdeck.sdPlugin', 'plugin', 'index.js');
const NODE = process.env.FLIGHTDECK_NODE || process.execPath;
const MINUTES = Number(process.argv[2]) || 10;
const PASS = 'Soak-Pass_7';
const TICK = 100; // clock ticks per second in /proc/<pid>/stat (USER_HZ on Linux)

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

function procStats(pid) {
  try {
    const status = fs.readFileSync(`/proc/${pid}/status`, 'utf8');
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ');
    return {
      rssMb: Number(status.match(/VmRSS:\s+(\d+)/)[1]) / 1024,
      fds: fs.readdirSync(`/proc/${pid}/fd`).length,
      threads: Number(status.match(/Threads:\s+(\d+)/)[1]),
      cpuTicks: Number(stat[11]) + Number(stat[12]), // utime + stime
    };
  } catch {
    return null;
  }
}

(async () => {
  if (!fs.existsSync(ENTRY)) throw new Error('build the plugin first (npm run build)');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fd-soak-'));
  const dir = path.join(tmp, 'StarCitizen', 'LIVE', 'USER', 'Client', '0', 'Profiles', 'default');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'attributes.xml'), `<Attributes Version="1">\n <Attr name="GameTelemetryPassphrase" value="${PASS}"/>\n</Attributes>\n`);

  const sim = new ShipSim();
  let game = await startMockGame({ passphrase: PASS, sim });
  const port = game.port;
  const host = await new MockHost().start();
  await host.launch(ENTRY, {
    node: NODE,
    env: { FLIGHTDECK_TELEMETRY_ADDR: `127.0.0.1:${port}`, FLIGHTDECK_GAME_ROOTS: path.join(tmp, 'StarCitizen', 'LIVE'), FLIGHTDECK_LOG_DIR: path.join(tmp, 'log') },
  });
  for (const [ctx, type, settings] of KEYS) host.appear(ctx, type, settings);
  host.appLaunched();
  await host.waitForText('k-link', /^GAME LINK \| LINKED/, 10000);
  const pid = host.child.pid;
  console.log(`soak: ${MINUTES} min, plugin pid ${pid} on ${NODE.includes('v20.8.1') ? 'Node 20.8.1' : process.version}, ${KEYS.length} keys`);

  // The game keeps changing.
  let t = 0;
  let paused = false; // while a probe times a change
  const wiggle = setInterval(() => {
    if (paused) return;
    t += 1;
    const s = sim.ship;
    s.speed = Math.max(0, 150 + 140 * Math.sin(t / 7) + Math.random() * 3);
    s.altitude = 2000 + 1500 * Math.sin(t / 11);
    s.shields = 0.5 + 0.5 * Math.sin(t / 13);
    s.health = 0.6 + 0.4 * Math.cos(t / 17);
    s.boost = t % 40 < 10 ? { engaged: true, output: 1, reserves: 1 - (t % 40) / 10, critical: t % 40 > 8 } : { engaged: false, output: 0, reserves: Math.min(1, ((t % 40) - 10) / 30), critical: false };
    s.annunciators.hit = t % 25 < 3 ? 'MAJOR_FLASHING' : 'OFF';
    s.annunciators.shld = s.shields < 0.2 ? 'MINOR_ON' : 'OFF';
    if (t % 50 === 0) s.mode = s.mode === 'SCM' ? 'NAVIGATION' : 'SCM';
    if (t % 300 === 0) sim.player.crime = (sim.player.crime + 1) % 6;
    if (t % 600 === 0) {
      sim.player.contract.revision += 1;
      sim.player.contract.objectives_completed = (sim.player.contract.objectives_completed + 1) % 4;
    }
    if (t % 900 === 450) sim.die();
    if (t % 900 === 500) sim.respawn();
  }, 200);

  // Presses now and then.
  const presser = setInterval(() => {
    host.press('k-lights', 'toggle').catch(() => {});
    host.press('k-ready', 'button').catch(() => {});
  }, 30000);

  // The game drops and comes back every minute.
  let flaps = 0;
  let lastDrop = 0;
  const flapper = setInterval(async () => {
    flaps += 1;
    lastDrop = Date.now();
    await game.stop();
    await sleep(3000);
    game = await startMockGame({ passphrase: PASS, sim, port });
  }, 60000);

  // Samples.
  const samples = [];
  let prev = procStats(pid);
  let prevImages = [...host.imageCount.values()].reduce((a, b) => a + b, 0);
  const latencies = [];
  let cutByDrop = 0; // probes the game dropped in the middle of
  const started = Date.now();
  let probe = 0;
  while (Date.now() - started < MINUTES * 60000) {
    await sleep(5000);
    const now = procStats(pid);
    if (!now) {
      console.log('PROBLEM: the plugin process is gone');
      break;
    }
    const images = [...host.imageCount.values()].reduce((a, b) => a + b, 0);
    samples.push({ at: (Date.now() - started) / 1000, rss: now.rssMb, fds: now.fds, threads: now.threads, cpu: ((now.cpuTicks - prev.cpuTicks) / TICK / 5) * 100, redraws: (images - prevImages) / 5 });
    prev = now;
    prevImages = images;

    // How fast a change in the game reaches a key: a unique speed, timed to the key.
    if (/LINKED/.test(host.text('k-link'))) {
      probe += 1;
      paused = true;
      await sleep(250);
      const kmh = 9000 + probe; // far above the wiggle's range
      const t0 = Date.now();
      sim.ship.speed = kmh / 3.6;
      const want = `SPEED | ${kmh.toLocaleString('en-US').replace(/,/g, '')} | km/h`;
      try {
        await host.waitFor(() => host.text('k-speed') === want, 3000, 'probe');
        latencies.push(Date.now() - t0);
      } catch {
        if (lastDrop >= t0 - 250) cutByDrop += 1; // the game went away mid-probe
        else latencies.push(Infinity); // never arrived
      }
      paused = false;
    }
  }
  clearInterval(wiggle);
  clearInterval(presser);
  clearInterval(flapper);

  // Results.
  const minute = (from, to) => samples.filter((s) => s.at > from && s.at <= to);
  const avg = (list, k) => list.reduce((a, s) => a + s[k], 0) / Math.max(1, list.length);
  const first = minute(60, 120);
  const last = minute((MINUTES - 1) * 60, MINUTES * 60);
  const perKey = [...host.imageCount.entries()].map(([k, n]) => [k, n / ((Date.now() - started) / 1000)]);
  const lat = latencies.slice().sort((a, b) => a - b);
  console.log(`samples: ${samples.length}, game drops: ${flaps}`);
  console.log(`memory (RSS): ${avg(first, 'rss').toFixed(1)} MB in minute 2, ${avg(last, 'rss').toFixed(1)} MB in the last minute, peak ${Math.max(...samples.map((s) => s.rss)).toFixed(1)} MB`);
  console.log(`open handles: ${Math.min(...samples.map((s) => s.fds))} to ${Math.max(...samples.map((s) => s.fds))}; threads ${Math.min(...samples.map((s) => s.threads))} to ${Math.max(...samples.map((s) => s.threads))}`);
  console.log(`CPU: ${avg(samples, 'cpu').toFixed(1)}% of one core on average, peak ${Math.max(...samples.map((s) => s.cpu)).toFixed(1)}%`);
  console.log(`redraws: ${avg(samples, 'redraws').toFixed(1)} pictures a second for all ${KEYS.length} keys; busiest key ${perKey.sort((a, b) => b[1] - a[1])[0][0]} at ${perKey[0][1].toFixed(2)} a second`);
  if (lat.length) console.log(`game to key: median ${lat[Math.floor(lat.length / 2)]} ms, worst ${lat[lat.length - 1]} ms over ${lat.length} probes${cutByDrop ? ` (${cutByDrop} more cut short by a game drop)` : ''}`);
  let bad = 0;
  const lost = lat.filter((x) => x === Infinity).length;
  if (lost) {
    bad += lost;
    console.log(`PROBLEM: ${lost} changes never reached the key`);
  }
  for (const [ctx, svg] of host.images) for (const p of lint(svg)) {
    bad += 1;
    console.log(`PROBLEM: ${ctx}: ${p}`);
  }
  const logText = fs.readFileSync(path.join(tmp, 'log', 'flightdeck.log'), 'utf8');
  const errors = logText.split('\n').filter((l) => / (ERROR|error) /.test(l) || /uncaught|crashed/.test(l));
  const dumps = (logText.match(/ DEBUG frame /g) || []).length; // with FLIGHTDECK_LOG=debug
  console.log(`log: ${(logText.length / 1024).toFixed(0)} KB, ${errors.length} error lines${errors.length ? ': ' + errors.slice(0, 3).join(' / ') : ''}${dumps ? `, ${dumps} frames kept by the detailed log` : ''}`);
  if (logText.includes(PASS)) errors.push('passphrase');
  if (logText.includes('WizardlyGaming')) errors.push('player name');
  for (const leak of errors.filter((e) => e === 'passphrase' || e === 'player name')) console.log(`PROBLEM: the log holds the ${leak}`);
  fs.writeFileSync(path.join(tmp, 'samples.json'), JSON.stringify(samples));
  console.log(`samples saved to ${path.join(tmp, 'samples.json')}`);
  await host.stop();
  await game.stop();
  process.exit(bad || errors.length ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
