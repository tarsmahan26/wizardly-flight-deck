'use strict';
// End to end: the built plugin, started the way VSD Craft starts it, against a fake VSD Craft
// and a fake game. Run `npm run build` first. Set FLIGHTDECK_NODE to test with another Node.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const http = require('node:http');
const path = require('node:path');
const { MockHost, sleep } = require('../lib/mock-host');
const { startMockGame } = require('../lib/mock-game');
const { ShipSim } = require('../lib/sim');

const ROOT = path.resolve(__dirname, '..', '..');
const ENTRY = path.join(ROOT, 'build', 'com.wizardlygaming.streamdock.flightdeck.sdPlugin', 'plugin', 'index.js');
const NODE = process.env.FLIGHTDECK_NODE || process.execPath;
const PASS = 'Wizard-Pass_42!';

function freePort() {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

function writeProfile(channelDir, passphrase) {
  const dir = path.join(channelDir, 'USER', 'Client', '0', 'Profiles', 'default');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'attributes.xml'), `<Attributes Version="1">\n <Attr name="GameTelemetryPassphrase" value="${passphrase}"/>\n</Attributes>\n`);
}

const KEYS = [
  ['k-link', 'link', {}],
  ['k-boost', 'boost', {}],
  ['k-shields', 'status', { field: 'shields' }],
  ['k-gear', 'toggle', { field: 'gear' }],
  ['k-lights', 'toggle', { field: 'lights' }],
  ['k-speed', 'readout', { field: 'speed' }],
  ['k-mission', 'readout', { field: 'mission' }],
  ['k-mtime', 'readout', { field: 'mission_time' }],
  ['k-qt', 'quantum', { press: 'toggle' }],
  ['k-mode', 'mode', { press: 'cycle' }],
  ['k-warn', 'warnings', { lamp: 'all' }],
  ['k-ready', 'button', { gameAction: 'v_flightready', label: '', holdMs: 0 }],
  ['k-boom', 'button', { gameAction: 'v_self_destruct', label: '', holdMs: 0 }],
  ['k-ping', 'button', { gameAction: 'v_invoke_ping', label: '', holdMs: 2000 }],
];

test('the plugin end to end', { timeout: 120000 }, async (t) => {
  assert.ok(fs.existsSync(ENTRY), 'build the plugin first (npm run build)');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fd-e2e-'));
  const live = path.join(tmp, 'StarCitizen', 'LIVE');
  writeProfile(live, PASS);
  const port = await freePort();

  const host = await new MockHost().start();
  t.after(() => host.stop());
  await host.launch(ENTRY, {
    node: NODE,
    env: {
      FLIGHTDECK_TELEMETRY_ADDR: `127.0.0.1:${port}`,
      FLIGHTDECK_GAME_ROOTS: live,
      FLIGHTDECK_LOG_DIR: path.join(tmp, 'log'),
      FLIGHTDECK_LOG: 'debug',
      FLIGHTDECK_LAUNCH_GRACE_MS: '2500',
      FLIGHTDECK_NOT_GAME_MS: '3000',
    },
  });
  for (const [ctx, type, settings] of KEYS) host.appear(ctx, type, settings);
  let game = null;
  t.after(() => game && game.stop());

  await t.test('with the game off, keys say so', async () => {
    await host.waitForText('k-link', 'GAME OFF');
    await host.waitForText('k-boost', 'GAME OFF');
    assert.match(host.text('k-ready'), /FLIGHT \| READY/);
  });

  await t.test('with the game running but telemetry off, the link key says how to fix it', async () => {
    host.appLaunched();
    // Right after launch a closed port is the game still loading, not telemetry switched off.
    await host.waitForText('k-link', 'LINKING | GAME STARTING', 2000);
    await host.waitForText('k-link', 'TELEMETRY | TURN ON IN | OPTIONS', 8000);
  });

  await t.test('once telemetry is on, the plugin finds the passphrase and goes live', async () => {
    // This PC's clock runs 90 s ahead of the game's servers; mission times must not.
    const sim = new ShipSim({ clockSkewMs: -90000 });
    game = await startMockGame({ port, passphrase: PASS, sim });
    await host.waitForText('k-link', 'LINKED | RSI PERSEUS', 8000);
    await host.waitForText('k-boost', '100% | READY | BOOST');
    await host.waitForText('k-shields', '100% | SHIELDS');
    await host.waitForText('k-gear', 'GEAR | DOWN');
    await host.waitForText('k-speed', 'SPEED | 0 | km/h');
    await host.waitForText('k-mission', 'MISSION | 1/3 | ESCORT FUEL TANK');
    await host.waitForText('k-mtime', /^TIME LEFT \| 24:5\d \| ESCORT FUEL TANK$/); // 25 minutes on the server's clock
    await host.waitForText('k-qt', 'QUANTUM | STANDBY | SCM MODE');
    await host.waitForText('k-mode', 'MODE | SCM | COMBAT');
    assert.match(host.text('k-warn'), /^PWR \| WPN \| THR \| SHLD/);
  });

  await t.test('live values follow the game', async () => {
    game.sim.ship.speed = 187.6;
    game.sim.ship.shields = 0.2;
    game.sim.ship.boost = { engaged: true, output: 1, reserves: 0.44, critical: false };
    await host.waitForText('k-speed', 'SPEED | 675 | km/h'); // 187.6 m/s, shown in km/h like the HUD
    await host.waitForText('k-shields', '20% | SHIELDS');
    await host.waitForText('k-boost', '44% | BOOSTING | BOOST');
    game.sim.ship.boost = { engaged: false, output: 0, reserves: 0.6, critical: false };
    await host.waitForText('k-boost', '60% | RECHARGE | BOOST');
  });

  await t.test('pressing the gear key raises the gear in the game', async () => {
    await host.press('k-gear', 'toggle');
    await host.waitFor(() => game.calls.some((c) => c.name === 'v_toggle_landing_system'), 3000, 'the gear action');
    await host.waitForText('k-gear', 'GEAR | MOVING');
    await host.waitForText('k-gear', 'GEAR | UP', 4000);
  });

  await t.test('master mode cycles and shows the spool', async () => {
    await host.press('k-mode', 'mode');
    await host.waitForText('k-mode', 'SPOOLING');
    await host.waitForText('k-mode', 'MODE | NAV | NAVIGATION', 4000);
  });

  await t.test('in NAV mode the quantum drive spools, calibrates on a destination, then is ready', async () => {
    await host.waitForText('k-qt', 'QUANTUM | SPOOLING', 3000);
    await host.waitForText('k-qt', 'QUANTUM | SPOOLED | SET DESTINATION', 6000);
    game.sim.ship.quantum.dest = 'ArcCorp';
    await host.waitForText('k-qt', 'QUANTUM | CALIBRATING', 3000);
    await host.waitForText('k-qt', 'QUANTUM | READY | ARCCORP', 5000);
    // The jump: align, travel with a countdown, then the arrival time goes away and it cools.
    Object.assign(game.sim.ship.quantum, { state: 'ALIGNING' });
    await host.waitForText('k-qt', 'QUANTUM | ALIGNING', 3000);
    Object.assign(game.sim.ship.quantum, { state: 'TRAVELING', eta: 64, distance: 2.5e9 });
    await host.waitForText('k-qt', 'QUANTUM | 1:04 | 2.50 Gm | ARCCORP', 3000);
    Object.assign(game.sim.ship.quantum, { eta: undefined, distance: undefined });
    await host.waitForText('k-qt', 'QUANTUM | COOLDOWN', 3000);
    Object.assign(game.sim.ship.quantum, { state: 'IDLE', spool: 0, calibration: 0, dest: '' });
    game.sim.apply('v_master_mode_set_scm');
    await host.waitForText('k-qt', 'QUANTUM | STANDBY | SCM MODE', 4000);
  });

  await t.test('a game action key sends its action once per press', async () => {
    const before = game.calls.length;
    await host.press('k-ready', 'button');
    await host.press('k-ready', 'button', 10); // within the game's 200 ms limit: not sent again
    await sleep(400);
    const sent = game.calls.slice(before).filter((c) => c.name === 'v_flightready');
    assert.equal(sent.length, 1);
  });

  await t.test('a holdable action is held for the time set', async () => {
    await host.press('k-ping', 'button');
    await host.waitFor(() => game.calls.some((c) => c.name === 'v_invoke_ping' && c.hold_ms === 2000), 3000, 'the ping hold');
  });

  await t.test('self destruct needs a 1.5 second hold', async () => {
    await host.press('k-boom', 'button', 80);
    await host.waitForText('k-boom', 'KEEP HOLDING');
    await sleep(300);
    assert.ok(!game.calls.some((c) => c.name === 'v_self_destruct'), 'a tap must not send it');
    await host.press('k-boom', 'button', 1800);
    await host.waitFor(() => game.calls.some((c) => c.name === 'v_self_destruct'), 3000, 'the confirmed self destruct');
  });

  await t.test('the settings panel gets the link status and the game\'s action list', async () => {
    host.piOpen('k-ready', 'button');
    await host.waitFor(() => host.pi.get('k-ready') && host.pi.get('k-ready').live, 3000, 'a status report');
    const report = host.pi.get('k-ready');
    assert.equal(report.fromGame, true);
    assert.equal(report.ship, 'RSI Perseus');
    assert.ok(report.actions.some((a) => a.name === 'v_flightready' && a.label === 'FLIGHT READY'));
    assert.ok(report.actions.some((a) => a.name === 'v_invoke_ping' && a.holdable));
    host.piSend('k-ready', 'button', { type: 'hello' });
    host.piClose('k-ready', 'button');
  });

  await t.test('changing a key in the settings redraws it', async () => {
    host.changeSettings('k-speed', 'readout', { field: 'uec' });
    await host.waitForText('k-speed', 'aUEC | 5.80M');
  });

  await t.test('a wrong passphrase typed in the settings shows on the link key, and clearing it recovers', async () => {
    host.piSetGlobals({ passphrase: 'not-the-one', port: '', gameFolder: '', debugLog: true });
    await host.waitForText('k-link', 'PASSPHRASE | WRONG ONE', 6000);
    host.piSetGlobals({ passphrase: '', port: '', gameFolder: '', debugLog: true });
    await host.waitForText('k-link', 'LINKED', 6000);
  });

  await t.test('after the player regenerates the passphrase, the plugin reads the new one', async () => {
    const next = 'Regenerated-77';
    const opened = game.streamsOpened;
    writeProfile(live, next);
    game.regenerate(next);
    await host.waitFor(() => game.streamsOpened > opened, 8000, 'a new stream with the new passphrase');
    await host.waitForText('k-link', 'LINKED', 3000);
    await host.waitForText('k-boost', 'BOOST', 3000);
  });

  await t.test('dying turns the borders red until respawn', async () => {
    game.sim.die();
    await host.waitFor(() => host.images.get('k-boost').includes('stroke="rgb(255,61,61)"'), 3000, 'a red border');
    game.sim.respawn();
    await host.waitFor(() => !host.images.get('k-shields').includes('stroke="rgb(255,61,61)" stroke-width="2"/>'), 3000, 'the border back to normal');
  });

  await t.test('with game actions off, a press says ACTIONS OFF', async () => {
    game.actionsEnabled = false;
    const alertsBefore = host.alerts.length;
    await host.press('k-lights', 'toggle');
    await host.waitForText('k-link', 'ACTIONS OFF', 3000);
    assert.ok(host.alerts.length > alertsBefore, 'the key flashed an alert');
    await host.press('k-ready', 'button');
    await host.waitForText('k-ready', 'ACTIONS OFF', 3000);
    game.actionsEnabled = true;
  });

  await t.test('when the game freezes and repeats its last frame, keys grey out as stale', async () => {
    game.frozen = true;
    await host.waitForText('k-link', 'STALE', 8000);
    game.frozen = false;
    await host.waitForText('k-link', 'LINKED', 4000);
  });

  await t.test('a frozen game in its menus is not stale: a still menu is expected', async () => {
    game.sim.inGame = false;
    await host.waitForText('k-link', 'LINKED | MAIN MENU', 3000);
    game.frozen = true;
    await sleep(6500);
    assert.match(host.text('k-link'), /LINKED \| MAIN MENU/);
    game.frozen = false;
    game.sim.inGame = true;
    await host.waitForText('k-link', 'LINKED | RSI PERSEUS', 3000);
  });

  await t.test('a refused passphrase is not tried again and again', async () => {
    const before = game.authFailures;
    host.piSetGlobals({ passphrase: 'still-not-it', port: '', gameFolder: '', debugLog: true });
    await host.waitForText('k-link', 'PASSPHRASE | WRONG ONE', 6000);
    await sleep(8000);
    // One refusal and one retry at most: the game throttles every client after a burst of them.
    assert.ok(game.authFailures - before <= 2, `tried a refused passphrase ${game.authFailures - before} times in 8 s`);
    host.piSetGlobals({ passphrase: '', port: '', gameFolder: '', debugLog: true });
    await host.waitForText('k-link', 'LINKED', 6000);
  });

  await t.test('a game that closes the stream at once is not redialled in a tight loop', async () => {
    game.endStreamsAtOnce = true;
    const opened = game.streamsOpened;
    game.endStreams();
    await sleep(6000);
    const redials = game.streamsOpened - opened;
    assert.ok(redials >= 1 && redials <= 6, `redialled ${redials} times in 6 s`);
    game.endStreamsAtOnce = false;
    await host.waitForText('k-link', 'LINKED', 15000);
  });

  await t.test('when the game exits, keys go back to GAME OFF', async () => {
    await game.stop();
    game = null;
    host.appTerminated();
    await host.waitForText('k-link', 'GAME OFF', 12000);
    await host.waitForText('k-boost', 'GAME OFF', 2000);
  });

  await t.test('another app on the port reads PORT IN USE, not GAME STARTING', async () => {
    const web = http.createServer((req, res) => res.end('not a game'));
    await new Promise((resolve) => web.listen(port, '127.0.0.1', resolve));
    try {
      host.piOpen('k-link', 'link');
      await host.press('k-link', 'link'); // retry now rather than at the next backoff
      await host.waitForText('k-link', 'LINKING | GAME STARTING', 5000);
      await host.waitForText('k-link', 'LINK ERROR | PORT IN USE', 12000);
      await host.waitFor(() => {
        const r = host.pi.get('k-link');
        return r && r.link.state === 'error' && r.link.detail === 'not the game' && r.port === port;
      }, 4000, 'a PORT IN USE report');
      await host.waitForText('k-boost', 'LINK ERROR', 2000);
      host.piClose('k-link', 'link');
    } finally {
      const closed = new Promise((resolve) => web.close(resolve));
      web.closeAllConnections();
      await closed;
    }
    await host.press('k-link', 'link');
    await host.waitForText('k-link', 'GAME OFF', 8000);
  });

  await t.test('the log never holds the passphrase', async () => {
    const logText = fs.readFileSync(path.join(tmp, 'log', 'flightdeck.log'), 'utf8');
    assert.ok(logText.includes('telemetry: live'), 'the log records the link');
    for (const secret of [PASS, 'Regenerated-77', 'not-the-one']) assert.ok(!logText.includes(secret), `log leaked ${secret}`);
    // The detailed log keeps a whole frame now and then, without the player's name.
    assert.match(logText, /DEBUG frame \{"header"/);
    assert.ok(!logText.includes('WizardlyGaming'), 'log holds the player name');
  });

  await t.test('the plugin exits when VSD Craft closes', async () => {
    const exited = new Promise((resolve) => host.once('exit', resolve));
    host.socket.close();
    const code = await Promise.race([exited, sleep(3000).then(() => 'still running')]);
    assert.equal(code, 0);
  });
});
