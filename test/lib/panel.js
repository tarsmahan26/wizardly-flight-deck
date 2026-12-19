'use strict';
// The settings panel, loaded in a simulated browser with a fake VSD Craft socket.
// Needs `npm run build` first (it uses the generated pi-data.js).

const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const PI = path.resolve(__dirname, '..', '..', 'build', 'com.wizardlygaming.streamdock.flightdeck.sdPlugin', 'propertyInspector');
const PREFIX = 'com.wizardlygaming.streamdock.flightdeck.';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function openPanel(type, settings = {}) {
  const html = fs.readFileSync(path.join(PI, 'index.html'), 'utf8').replace(/<script[^>]*><\/script>/g, '');
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://localhost/propertyInspector/index.html' });
  const { window } = dom;
  const sent = [];
  class FakeSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      FakeSocket.last = this;
      setTimeout(() => this.onopen && this.onopen(), 0);
    }
    send(text) {
      sent.push(JSON.parse(text));
    }
  }
  window.WebSocket = FakeSocket;
  window.eval(fs.readFileSync(path.join(PI, 'pi-data.js'), 'utf8'));
  window.eval(fs.readFileSync(path.join(PI, 'pi.js'), 'utf8'));
  const actionInfo = JSON.stringify({ action: PREFIX + type, context: 'key-ctx', device: 'M18', payload: { settings, coordinates: { row: 0, column: 0 } } });
  window.connectElgatoStreamDeckSocket(28196, 'pi-uuid', 'registerPropertyInspector', JSON.stringify({ application: { language: 'en' } }), actionInfo);
  const $ = (id) => window.document.getElementById(id);
  const receive = (msg) => FakeSocket.last.onmessage({ data: JSON.stringify(msg) });
  const receiveRaw = (data) => FakeSocket.last.onmessage({ data });
  const change = (id, value) => {
    const el = $(id);
    if (el.type === 'checkbox') el.checked = value;
    else el.value = value;
    el.dispatchEvent(new window.Event('change'));
  };
  // Typing or pasting, without leaving the box (no change event).
  const typeInto = (id, value) => {
    const el = $(id);
    el.value = value;
    el.dispatchEvent(new window.Event('input'));
  };
  const lastOf = (event) => [...sent].reverse().find((m) => m.event === event);
  return { window, $, sent, receive, receiveRaw, change, typeInto, lastOf };
}

module.exports = { openPanel, PREFIX, sleep };
