'use strict';
// The link to VSD Craft (the Stream Dock app). The app starts this plugin with
//   -port <n> -pluginUUID <id> -registerEvent <name> -info <json>
// and both sides then exchange JSON events over a local WebSocket.

const { EventEmitter } = require('node:events');
const WebSocket = require('ws');
const log = require('./log');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length - 1; i++) {
    const flag = argv[i];
    if (flag === '-port') out.port = argv[i + 1];
    else if (flag === '-pluginUUID') out.uuid = argv[i + 1];
    else if (flag === '-registerEvent') out.registerEvent = argv[i + 1];
    else if (flag === '-info') out.info = argv[i + 1];
  }
  // Fall back to the fixed positions the Stream Dock templates read.
  out.port ??= argv[3];
  out.uuid ??= argv[5];
  out.registerEvent ??= argv[7];
  out.info ??= argv[9];
  try {
    out.info = typeof out.info === 'string' ? JSON.parse(out.info) : out.info || {};
  } catch {
    out.info = {};
  }
  return out;
}

// SVG keys go out URL-encoded: the app URL-decodes the data URI once.
function svgDataUrl(svg) {
  return 'data:image/svg+xml;charset=utf8,' + encodeURIComponent(svg);
}

class Host extends EventEmitter {
  constructor({ port, uuid, registerEvent }) {
    super();
    this.uuid = uuid;
    this.registerEvent = registerEvent || 'registerPlugin';
    this.port = port;
    this.ws = null;
    this.open = false;
  }

  connect() {
    const url = `ws://127.0.0.1:${this.port}`;
    this.ws = new WebSocket(url);
    this.ws.on('open', () => {
      this.open = true;
      this.send({ event: this.registerEvent, uuid: this.uuid });
      this.emit('connected');
    });
    this.ws.on('message', (data) => {
      let msg;
      try {
        msg = JSON.parse(data.toString());
      } catch (err) {
        log.warn('host: unreadable message', err.message);
        return;
      }
      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return; // not an event
      this.emit('message', msg);
    });
    this.ws.on('close', () => {
      this.open = false;
      this.emit('closed');
    });
    this.ws.on('error', (err) => log.error('host: websocket error', err.message));
  }

  send(obj) {
    if (!this.open || !this.ws) return false;
    try {
      this.ws.send(JSON.stringify(obj));
      return true;
    } catch (err) {
      log.warn('host: send failed', err.message);
      return false;
    }
  }

  setImage(context, svg) {
    return this.send({ event: 'setImage', context, payload: { image: svgDataUrl(svg), target: 0 } });
  }

  setTitle(context, title) {
    return this.send({ event: 'setTitle', context, payload: { title, target: 0 } });
  }

  setSettings(context, settings) {
    return this.send({ event: 'setSettings', context, payload: settings });
  }

  getGlobalSettings() {
    return this.send({ event: 'getGlobalSettings', context: this.uuid });
  }

  setGlobalSettings(settings) {
    return this.send({ event: 'setGlobalSettings', context: this.uuid, payload: settings });
  }

  sendToPropertyInspector(context, action, payload) {
    return this.send({ event: 'sendToPropertyInspector', context, action, payload });
  }

  showAlert(context) {
    return this.send({ event: 'showAlert', context });
  }

  showOk(context) {
    return this.send({ event: 'showOk', context });
  }

  openUrl(url) {
    return this.send({ event: 'openUrl', payload: { url } });
  }
}

module.exports = { Host, parseArgs, svgDataUrl };
