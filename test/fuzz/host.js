'use strict';
// Fuzz: a storm of broken, odd and hostile messages from "VSD Craft" at the built plugin while it
// is linked to a fake game. Afterwards the plugin must still be running, still linked, still draw
// clean keys, never have pressed a game action faster than the game allows, and have logged no
// crash. Run `npm run build` first; set FLIGHTDECK_NODE to test with another Node.
//   node test/fuzz/host.js [messages=6000] [seed=1]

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
const COUNT = Number(process.argv[2]) || 6000;
let seed = (Number(process.argv[3]) || 1) >>> 0;
const PASS = 'Fuzz-Pass_99';
const PREFIX = 'com.wizardlygaming.streamdock.flightdeck.';

function rng() {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (list) => list[Math.floor(rng() * list.length)];
const chance = (p) => rng() < p;

const TYPES = ['boost', 'status', 'toggle', 'quantum', 'mode', 'warnings', 'readout', 'button', 'link'];
const EVENTS = ['willAppear', 'willDisappear', 'didReceiveSettings', 'keyDown', 'keyUp', 'didReceiveGlobalSettings', 'propertyInspectorDidAppear', 'propertyInspectorDidDisappear', 'sendToPlugin', 'applicationDidLaunch', 'applicationDidTerminate', 'systemDidWakeUp', 'titleParametersDidChange', 'deviceDidConnect', 'deviceDidDisconnect', 'dialRotate', 'touchTap', 'somethingNew', '', null, 42, 'constructor', '__proto__'];
const WEIRD = [null, undefined, true, false, 0, -1, 1e308, NaN, '', 'x', 'constructor', '__proto__', '<b>', 'W'.repeat(2000), [], [1, 'a'], {}, { a: { b: { c: {} } } }, '\u0000\ud800'];
const SETTINGS = [
  {},
  { field: 'speed' },
  { field: 'gear' },
  { field: 'constructor' },
  { field: 42 },
  { press: 'cycle' },
  { press: '__proto__' },
  { lamp: 'shld' },
  { lamp: [] },
  { gameAction: 'v_lights', label: 'Lights', holdMs: 0 },
  { gameAction: 'v_self_destruct' },
  { gameAction: { x: 1 }, label: 7, holdMs: 'lots' },
  { gameAction: 'v_invoke_ping', holdMs: 1e9 },
  'not an object',
  null,
  [1, 2],
];

function randomPayload() {
  if (chance(0.15)) return pick(WEIRD);
  const p = {};
  if (chance(0.7)) p.settings = chance(0.7) ? pick(SETTINGS) : pick(WEIRD);
  if (chance(0.3)) p.width = pick([144, 96, 0, -5, 1e9, 'big', null, 72.5]);
  if (chance(0.3)) p.height = pick([144, 96, 0, -5, 1e9, 'big', null, 72.5]);
  if (chance(0.3)) p.coordinates = pick([{ row: 0, column: 0 }, null, 'x', { row: -1 }]);
  if (chance(0.3)) p.application = pick(['StarCitizen.exe', 'C:\\Games\\StarCitizen\\LIVE\\Bin64\\StarCitizen.exe', 'notepad.exe', 42, null, '', '/'.repeat(500)]);
  if (chance(0.3)) p.type = pick(['hello', 'retry', 'globals', 'nope', 42, null]);
  if (chance(0.2)) p.isInMultiAction = pick([true, false, 'yes']);
  return p;
}

function randomGlobals() {
  return pick([
    { passphrase: 12345678, port: { a: 1 }, gameFolder: 42, debugLog: 'yes' },
    { passphrase: ['a'], port: 99999, gameFolder: null, debugLog: true },
    { passphrase: '', port: -1, gameFolder: '', debugLog: false },
    { passphrase: '', port: 1.5, gameFolder: 'C:\\Nowhere\\<>|', debugLog: 0 },
    { passphrase: 'x'.repeat(5000), port: '2942', gameFolder: '../../..', debugLog: null },
    'not an object',
    null,
    [],
  ]);
}

// The live keys: one of each type, plus the ones the storm makes.
const KEYS = [
  ['k-link', 'link', {}],
  ['k-boost', 'boost', {}],
  ['k-gear', 'toggle', { field: 'gear' }],
  ['k-lights', 'toggle', { field: 'lights' }],
  ['k-speed', 'readout', { field: 'speed' }],
  ['k-qt', 'quantum', { press: 'toggle' }],
  ['k-mode', 'mode', { press: 'cycle' }],
  ['k-warn', 'warnings', { lamp: 'all' }],
  ['k-ready', 'button', { gameAction: 'v_flightready', label: '', holdMs: 0 }],
  ['k-shields', 'status', { field: 'shields' }],
];

function randomMessage(socketSend) {
  const roll = rng();
  if (roll < 0.06) {
    // Not JSON, or JSON that isn't an event.
    socketSend(pick(['not json', '', '{', '}', 'null', '42', '"text"', '[]', '[{"event":"keyDown"}]', 'true', '{"event":', '\u0000', '{"event":"willAppear","context":"a","action":"' + PREFIX + 'boost","payload":' + '['.repeat(3000) + ']'.repeat(3000) + '}']));
    return;
  }
  if (roll < 0.08) {
    socketSend(Buffer.from(Array.from({ length: 1 + Math.floor(rng() * 64) }, () => Math.floor(rng() * 256))));
    return;
  }
  const msg = {};
  msg.event = chance(0.9) ? pick(EVENTS.slice(0, 12)) : pick(EVENTS);
  if (chance(0.95)) msg.context = chance(0.7) ? pick(KEYS)[0] : chance(0.7) ? `storm-${Math.floor(rng() * 30)}` : pick(WEIRD);
  if (chance(0.9)) msg.action = chance(0.85) ? PREFIX + pick(TYPES) : pick([PREFIX + 'constructor', PREFIX + '__proto__', 'com.other.plugin.action', '', 42, null, PREFIX]);
  if (chance(0.5)) msg.device = pick(['M18', '', null, 7]);
  if (msg.event === 'didReceiveGlobalSettings') msg.payload = { settings: randomGlobals() };
  else if (chance(0.9)) msg.payload = randomPayload();
  socketSend(JSON.stringify(msg));
}

(async () => {
  if (!fs.existsSync(ENTRY)) throw new Error('build the plugin first (npm run build)');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fd-hostfuzz-'));
  const live = path.join(tmp, 'StarCitizen', 'LIVE');
  const dir = path.join(live, 'USER', 'Client', '0', 'Profiles', 'default');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'attributes.xml'), `<Attributes Version="1">\n <Attr name="GameTelemetryPassphrase" value="${PASS}"/>\n</Attributes>\n`);

  const game = await startMockGame({ passphrase: PASS, sim: new ShipSim() });
  const host = await new MockHost().start();
  let exitCode = null;
  host.on('exit', (code) => (exitCode = code));
  await host.launch(ENTRY, {
    node: NODE,
    env: {
      FLIGHTDECK_TELEMETRY_ADDR: `127.0.0.1:${game.port}`,
      FLIGHTDECK_GAME_ROOTS: live,
      FLIGHTDECK_LOG_DIR: path.join(tmp, 'log'),
      FLIGHTDECK_LOG: 'info',
    },
  });
  for (const [ctx, type, settings] of KEYS) host.appear(ctx, type, settings);
  await host.waitForText('k-link', /^GAME LINK \| LINKED/, 10000);
  console.log('linked; starting the storm');

  // The storm. Presses come in bursts too, to check the plugin's own rate limit.
  const send = (data) => host.socket.send(data);
  const started = Date.now();
  for (let i = 0; i < COUNT; i++) {
    if (chance(0.03)) {
      for (let n = 0; n < 20; n++) {
        send(JSON.stringify({ event: 'keyDown', action: PREFIX + 'toggle', context: 'k-lights', payload: { settings: { field: 'lights' } } }));
        send(JSON.stringify({ event: 'keyUp', action: PREFIX + 'toggle', context: 'k-lights', payload: { settings: { field: 'lights' } } }));
      }
    } else randomMessage(send);
    if (i % 200 === 0) await sleep(20); // let the plugin breathe now and then, as the app would
  }
  const stormMs = Date.now() - started;
  await sleep(1500);

  const problems = [];
  const fail = (what) => problems.push(what);

  // Still running?
  if (exitCode !== null) fail(`the plugin exited with code ${exitCode}`);

  // Put the settings right and the link must come back.
  host.piSetGlobals({ passphrase: '', port: '', gameFolder: '', debugLog: false });
  for (const [ctx, type, settings] of KEYS) host.appear(ctx, type, settings);
  host.appLaunched();
  await host.waitForText('k-link', /^GAME LINK \| LINKED/, 20000).catch((e) => fail(`not linked again after the storm: ${e.message} (${host.text('k-link')})`));

  // Keys still draw clean pictures and follow the game.
  game.sim.ship.speed = 100;
  await host.waitForText('k-speed', 'SPEED | 360 | km/h', 5000).catch((e) => fail(`speed key stopped following the game: ${e.message}`));
  for (const [ctx] of KEYS) {
    const svg = host.images.get(ctx);
    if (!svg) fail(`no picture for ${ctx}`);
    else for (const p of lint(svg)) fail(`${ctx}: ${p}`);
  }
  for (const [ctx, svg] of host.images) for (const p of lint(svg)) fail(`${ctx} picture: ${p}`);

  // A burst of presses on one key: the plugin must space them out as the game requires.
  const lightsBefore = game.calls.filter((c) => c.name === 'v_lights').length;
  const burstStart = Date.now();
  while (Date.now() - burstStart < 1000) {
    send(JSON.stringify({ event: 'keyDown', action: PREFIX + 'toggle', context: 'k-lights', payload: { settings: { field: 'lights' } } }));
    send(JSON.stringify({ event: 'keyUp', action: PREFIX + 'toggle', context: 'k-lights', payload: { settings: { field: 'lights' } } }));
    await sleep(10);
  }
  await sleep(500);
  const lightsSent = game.calls.filter((c) => c.name === 'v_lights').length - lightsBefore;
  if (lightsSent < 1 || lightsSent > 6) fail(`a 1 s burst of about 80 presses sent v_lights ${lightsSent} times (want 1 to 6)`);

  // No game action faster than the game allows (one per 200 ms for the same action).
  const byName = new Map();
  for (const c of game.calls) {
    const list = byName.get(c.name) || [];
    list.push(c.at);
    byName.set(c.name, list);
  }
  for (const [name, times] of byName) {
    times.sort((a, b) => a - b);
    for (let i = 1; i < times.length; i++) if (times[i] - times[i - 1] < 200) fail(`${name} sent twice within ${times[i] - times[i - 1]} ms`);
  }

  // The log: no crash, no uncaught errors.
  const logText = fs.readFileSync(path.join(tmp, 'log', 'flightdeck.log'), 'utf8');
  const bad = logText.split('\n').filter((l) => /uncaught|unhandled rejection|loop crashed|render failed|press failed/.test(l));
  for (const l of bad.slice(0, 10)) fail(`log: ${l.slice(0, 300)}`);
  if (bad.length > 10) fail(`log: ${bad.length - 10} more such lines`);
  if (logText.includes(PASS)) fail('the log holds the passphrase');

  const rss = await new Promise((resolve) => {
    fs.readFile(`/proc/${host.child.pid}/status`, 'utf8', (err, text) => resolve(err ? null : Number((text.match(/VmRSS:\s+(\d+)/) || [])[1]) / 1024));
  });

  console.log(`press burst: about 80 presses in 1 s sent v_lights ${lightsSent} times`);
  console.log(`storm: ${COUNT} messages in ${(stormMs / 1000).toFixed(1)} s; game actions sent: ${game.calls.length} (${[...byName].map(([n, t]) => `${n} x${t.length}`).join(', ')}); plugin memory ${rss ? rss.toFixed(0) + ' MB' : 'n/a'}; log ${(logText.length / 1024).toFixed(0)} KB`);
  console.log(problems.length ? problems.map((p) => 'PROBLEM: ' + p).join('\n') : 'no problems');
  await host.stop();
  await game.stop();
  process.exit(problems.length ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
