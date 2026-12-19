'use strict';
// Wizardly Flight Deck: live Star Citizen ship telemetry on Stream Dock keys (VSD Craft).
// Unofficial and independent; neither endorsed nor supported by Roberts Space Industries or
// Cloud Imperium Games.

const path = require('node:path');
const log = require('./log');
const { Host, parseArgs } = require('./host');
const { Telemetry } = require('./telemetry');
const { KeyManager } = require('./keys');

const VERSION = process.env.FLIGHTDECK_VERSION || 'dev';
const GAME_EXES = ['starcitizen.exe', 'starcitizendev.exe'];

log.init({ dir: process.env.FLIGHTDECK_LOG_DIR || path.join(__dirname, 'log'), echo: !!process.env.FLIGHTDECK_ECHO_LOG, level: process.env.FLIGHTDECK_LOG || 'info' });
process.on('uncaughtException', (err) => log.error('uncaught', err));
process.on('unhandledRejection', (err) => log.error('unhandled rejection', err));

const args = parseArgs(process.argv);
log.info(`Wizardly Flight Deck ${VERSION} starting on node ${process.version}`);

// Settings shared by every key: the passphrase (blank = read it from the game profile),
// the port, and the game folder for players who installed the game somewhere else.
let globals = {};
function config() {
  const env = process.env.FLIGHTDECK_TELEMETRY_ADDR;
  // The game takes ports 1024 to 65535; anything else in a settings file means the default.
  const portOf = (v, fallback) => {
    const n = Number(v);
    return Number.isInteger(n) && n >= 1024 && n <= 65535 ? n : fallback;
  };
  let host = '127.0.0.1';
  let port = portOf(globals.port, 2942);
  if (env) {
    const [h, p] = env.split(':');
    host = h || host;
    port = portOf(p, port);
  }
  const text = (v) => (typeof v === 'string' ? v : ''); // from a settings file: may be anything
  return {
    host,
    port,
    passphrase: process.env.FLIGHTDECK_PASSPHRASE || text(globals.passphrase),
    gameFolder: text(globals.gameFolder),
  };
}

const host = new Host(args);
const telemetry = new Telemetry({ getConfig: config });
const keys = new KeyManager({ host, telemetry });

let lastReport = 0;
let lastDump = 0;
telemetry.on('status', () => {
  keys.drawAll();
  keys.pushStatus();
});
// With the detailed log on, one whole frame every 10 seconds, so a bug report shows what the
// game sent. The player's name is left out.
const withoutName = (key, value) => (key === 'player_name' ? '(left out)' : value);
telemetry.on('frame', (frame) => {
  const now = Date.now();
  if (keys.piContexts.size && now - lastReport > 2000) {
    lastReport = now;
    keys.pushStatus();
  }
  if (now - lastDump > 10000 && log.enabled('debug')) {
    lastDump = now;
    log.debug('frame', JSON.stringify(frame, withoutName));
  }
});

function applyGlobals(settings) {
  const before = JSON.stringify(config());
  globals = settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
  if (typeof globals.passphrase === 'string') log.addSecret(globals.passphrase.trim());
  log.setLevel(globals.debugLog ? 'debug' : process.env.FLIGHTDECK_LOG || 'info');
  if (JSON.stringify(config()) !== before) {
    log.info('game link settings changed; reconnecting');
    telemetry.forgetPassphrase();
    telemetry.restart();
  }
}

const isGame = (app) => GAME_EXES.includes(String(app || '').split(/[\\/]/).pop().toLowerCase());

host.on('message', (msg) => {
  switch (msg.event) {
    case 'willAppear':
      keys.appear(msg);
      break;
    case 'willDisappear':
      keys.disappear(msg);
      break;
    case 'didReceiveSettings':
      keys.settings(msg);
      break;
    case 'keyDown':
      keys.press(msg, 'keyDown');
      break;
    case 'keyUp':
      keys.press(msg, 'keyUp');
      break;
    case 'didReceiveGlobalSettings':
      applyGlobals((msg.payload && msg.payload.settings) || {});
      break;
    case 'propertyInspectorDidAppear':
      keys.piAppear(msg);
      break;
    case 'propertyInspectorDidDisappear':
      keys.piDisappear(msg);
      break;
    case 'sendToPlugin': {
      const p = msg.payload || {};
      if (p.type === 'globals') applyGlobals(p.settings || {});
      if (p.type === 'retry') {
        telemetry.forgetPassphrase();
        telemetry.kick();
      }
      if (p.type === 'hello' || p.type === 'retry' || p.type === 'globals') {
        if (msg.context) keys.piContexts.set(msg.context, msg.action);
        host.sendToPropertyInspector(msg.context, msg.action, keys.linkReport());
      }
      break;
    }
    case 'applicationDidLaunch':
      if (isGame(msg.payload && msg.payload.application)) telemetry.setGameRunning(true);
      break;
    case 'applicationDidTerminate':
      if (isGame(msg.payload && msg.payload.application)) telemetry.setGameRunning(false);
      break;
    case 'systemDidWakeUp':
      telemetry.kick();
      break;
    default:
      break;
  }
});

host.on('connected', () => {
  log.info('connected to VSD Craft');
  host.getGlobalSettings();
  telemetry.start();
  keys.start();
});

host.on('closed', () => {
  log.info('VSD Craft closed the connection; exiting');
  telemetry.stop();
  keys.stop();
  setTimeout(() => process.exit(0), 50);
});

host.connect();
