'use strict';
// A stand-in for VSD Craft: it starts the plugin the way the app does, speaks the same
// WebSocket events, keeps every key's latest picture, and can press keys and open the
// settings panel.

const { EventEmitter } = require('node:events');
const { spawn } = require('node:child_process');
const { WebSocketServer } = require('ws');

const PREFIX = 'com.wizardlygaming.streamdock.flightdeck.';

function decodeImage(url) {
  const marker = 'data:image/svg+xml;charset=utf8,';
  if (!url.startsWith(marker)) throw new Error(`unexpected image url: ${url.slice(0, 40)}`);
  return decodeURIComponent(url.slice(marker.length));
}

const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

// The words on a key face, top to bottom.
function textsOf(svg) {
  return [...svg.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map((m) => unescape(m[1]));
}

class MockHost extends EventEmitter {
  constructor() {
    super();
    this.uuid = 'plugin-uuid-test';
    this.socket = null;
    this.images = new Map(); // context -> svg
    this.imageCount = new Map();
    this.alerts = [];
    this.oks = [];
    this.pi = new Map(); // context -> last sendToPropertyInspector payload
    this.globals = {};
    this.settings = new Map();
    this.registered = false;
    this.messages = [];
    this.child = null;
    this.output = '';
  }

  start() {
    return new Promise((resolve) => {
      this.wss = new WebSocketServer({ host: '127.0.0.1', port: 0 }, () => {
        this.port = this.wss.address().port;
        resolve(this);
      });
      this.wss.on('connection', (socket) => {
        this.socket = socket;
        socket.on('message', (data) => this.onMessage(JSON.parse(data.toString())));
        socket.on('close', () => this.emit('pluginClosed'));
      });
    });
  }

  launch(entry, { env = {}, node = process.execPath } = {}) {
    const info = { application: { font: 'Segoe UI', language: 'en', platform: 'windows', version: '3.10.203.0' }, plugin: { uuid: 'com.wizardlygaming.streamdock.flightdeck', version: '0.1.1' }, devices: [{ id: 'M18', name: 'Stream Dock M18', size: { columns: 5, rows: 3 }, type: 0 }] };
    this.child = spawn(node, [entry, '-port', String(this.port), '-pluginUUID', this.uuid, '-registerEvent', 'registerPlugin', '-info', JSON.stringify(info)], {
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.child.stdout.on('data', (d) => (this.output += d));
    this.child.stderr.on('data', (d) => (this.output += d));
    this.child.on('exit', (code) => this.emit('exit', code));
    return this.waitFor(() => this.registered, 10000, 'plugin registration');
  }

  onMessage(msg) {
    this.messages.push(msg);
    switch (msg.event) {
      case 'registerPlugin':
        if (msg.uuid === this.uuid) this.registered = true;
        break;
      case 'setImage': {
        const svg = decodeImage(msg.payload.image);
        this.images.set(msg.context, svg);
        this.imageCount.set(msg.context, (this.imageCount.get(msg.context) || 0) + 1);
        break;
      }
      case 'getGlobalSettings':
        this.send({ event: 'didReceiveGlobalSettings', payload: { settings: this.globals } });
        break;
      case 'setGlobalSettings':
        this.globals = msg.payload || {};
        break;
      case 'setSettings':
        this.settings.set(msg.context, msg.payload);
        break;
      case 'sendToPropertyInspector':
        this.pi.set(msg.context, msg.payload);
        break;
      case 'showAlert':
        this.alerts.push(msg.context);
        break;
      case 'showOk':
        this.oks.push(msg.context);
        break;
      default:
        break;
    }
    this.emit('message', msg);
  }

  send(obj) {
    this.socket.send(JSON.stringify(obj));
  }

  // A key appears on the device. `type` is the action's last UUID part (boost, toggle, ...).
  appear(context, type, settings = {}, { width = 144, height = 144, row = 0, column = 0 } = {}) {
    this.settings.set(context, settings);
    this.send({ event: 'willAppear', action: PREFIX + type, context, device: 'M18', payload: { settings, coordinates: { row, column }, controller: 'Keypad', isInMultiAction: false, width, height } });
  }

  disappear(context, type) {
    this.send({ event: 'willDisappear', action: PREFIX + type, context, device: 'M18', payload: { settings: this.settings.get(context) || {}, coordinates: { row: 0, column: 0 } } });
  }

  changeSettings(context, type, settings) {
    this.settings.set(context, settings);
    this.send({ event: 'didReceiveSettings', action: PREFIX + type, context, device: 'M18', payload: { settings, coordinates: { row: 0, column: 0 }, width: 144, height: 144 } });
  }

  async press(context, type, holdMs = 60) {
    const settings = this.settings.get(context) || {};
    this.send({ event: 'keyDown', action: PREFIX + type, context, device: 'M18', payload: { settings, coordinates: { row: 0, column: 0 }, width: 144, height: 144 } });
    await sleep(holdMs);
    this.send({ event: 'keyUp', action: PREFIX + type, context, device: 'M18', payload: { settings, coordinates: { row: 0, column: 0 }, width: 144, height: 144 } });
  }

  // The settings panel: opening it, and messages from it.
  piOpen(context, type) {
    this.send({ event: 'propertyInspectorDidAppear', action: PREFIX + type, context, device: 'M18' });
  }

  piClose(context, type) {
    this.send({ event: 'propertyInspectorDidDisappear', action: PREFIX + type, context, device: 'M18' });
  }

  piSend(context, type, payload) {
    this.send({ event: 'sendToPlugin', action: PREFIX + type, context, payload });
  }

  // The panel saved new global settings: the app stores them and tells the plugin.
  piSetGlobals(settings) {
    this.globals = settings;
    this.send({ event: 'didReceiveGlobalSettings', payload: { settings } });
  }

  appLaunched(app = 'C:\\Program Files\\Roberts Space Industries\\StarCitizen\\LIVE\\Bin64\\StarCitizen.exe') {
    this.send({ event: 'applicationDidLaunch', payload: { application: app } });
  }

  appTerminated(app = 'StarCitizen.exe') {
    this.send({ event: 'applicationDidTerminate', payload: { application: app } });
  }

  texts(context) {
    const svg = this.images.get(context);
    return svg ? textsOf(svg) : [];
  }

  text(context) {
    return this.texts(context).join(' | ');
  }

  waitFor(predicate, timeoutMs = 8000, what = 'condition') {
    return new Promise((resolve, reject) => {
      const started = Date.now();
      const check = () => {
        let ok = false;
        try {
          ok = predicate();
        } catch {
          ok = false;
        }
        if (ok) {
          clearInterval(timer);
          resolve(ok);
        } else if (Date.now() - started > timeoutMs) {
          clearInterval(timer);
          reject(new Error(`timed out after ${timeoutMs} ms waiting for ${what}`));
        }
      };
      const timer = setInterval(check, 25);
      check();
    });
  }

  waitForText(context, pattern, timeoutMs = 8000) {
    const test = typeof pattern === 'string' ? (t) => t.includes(pattern) : (t) => pattern.test(t);
    return this.waitFor(() => test(this.text(context)), timeoutMs, `${context} to show ${pattern} (now: ${this.text(context)})`).catch((err) => {
      err.message += ` [last face: ${this.text(context)}]`;
      throw err;
    });
  }

  async stop() {
    if (this.child && this.child.exitCode === null) {
      const exited = new Promise((resolve) => this.child.once('exit', resolve));
      if (this.socket) this.socket.close();
      await Promise.race([exited, sleep(2000)]);
      if (this.child.exitCode === null) this.child.kill();
    }
    await new Promise((resolve) => this.wss.close(resolve));
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = { MockHost, textsOf, decodeImage, sleep, PREFIX };
