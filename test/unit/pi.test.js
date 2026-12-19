'use strict';
// The settings panel, loaded in a simulated browser with a fake VSD Craft socket.
// Needs `npm run build` first (it uses the generated pi-data.js).

const test = require('node:test');
const assert = require('node:assert/strict');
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
  return { window, $, sent, receive, change, typeInto, lastOf };
}

test('the panel registers and asks for the shared settings and the link status', async () => {
  const p = openPanel('boost');
  await sleep(10);
  assert.deepEqual(p.sent[0], { event: 'registerPropertyInspector', uuid: 'pi-uuid' });
  assert.deepEqual(p.sent[1], { event: 'getGlobalSettings', context: 'pi-uuid' });
  assert.deepEqual(p.sent[2], { event: 'sendToPlugin', action: PREFIX + 'boost', context: 'pi-uuid', payload: { type: 'hello' } });
  assert.equal(p.$('key-title').textContent, 'Boost');
  assert.equal(p.$('row-field').hidden, true);
});

test('a Ship Switch key picks its system, grouped, and saves it', async () => {
  const p = openPanel('toggle', { field: 'lights' });
  await sleep(10);
  assert.equal(p.$('field').value, 'lights');
  const groups = [...p.$('field').querySelectorAll('optgroup')].map((g) => g.label);
  assert.deepEqual(groups, ['Flight', 'Ship', 'Power', 'Flight assist', 'Weapons']);
  p.change('field', 'gear');
  await sleep(200);
  assert.deepEqual(p.lastOf('setSettings'), { event: 'setSettings', context: 'pi-uuid', payload: { field: 'gear' } });
});

test('settings sent by the app later fill the form', async () => {
  const p = openPanel('readout', { field: 'speed' });
  await sleep(10);
  p.receive({ event: 'didReceiveSettings', payload: { settings: { field: 'fps' } } });
  assert.equal(p.$('field').value, 'fps');
  assert.match(p.$('field-note').textContent, /Debug Info/);
  assert.equal(p.$('field-note').hidden, false);
});

test('a Game Action key offers the game\'s own list once linked, with hold times for holdable actions', async () => {
  const p = openPanel('button', { gameAction: 'v_flightready', label: '', holdMs: 0 });
  await sleep(10);
  assert.match(p.$('list-note').textContent, /Start the game/);
  p.receive({
    event: 'sendToPropertyInspector',
    payload: {
      type: 'status', link: { state: 'live' }, live: true, fromGame: true, ship: 'RSI Perseus',
      actions: [
        { name: 'v_flightready', category: 'spaceship_general', holdable: false, label: 'FLIGHT READY', group: 'Ship' },
        { name: 'v_invoke_ping', category: 'spaceship_radar', holdable: true, label: 'PING', group: 'Radar' },
        { name: 'v_self_destruct', category: 'spaceship_general', holdable: false, label: 'SELF DESTRUCT', group: 'Ship' },
      ],
    },
  });
  assert.match(p.$('list-note').textContent, /comes from the game/);
  assert.match(p.$('status-text').textContent, /Linked to Star Citizen, flying the RSI Perseus/);
  assert.equal(p.$('gameAction').value, 'v_flightready');
  assert.equal(p.$('row-hold').hidden, true);

  p.change('gameAction', 'v_invoke_ping');
  assert.equal(p.$('row-hold').hidden, false);
  p.change('holdMs', '2000');
  await sleep(200);
  assert.deepEqual(p.lastOf('setSettings').payload, { gameAction: 'v_invoke_ping', label: '', holdMs: 2000 });

  p.change('gameAction', 'v_self_destruct');
  assert.equal(p.$('confirm-note').hidden, false);
  await sleep(200);
  assert.deepEqual(p.lastOf('setSettings').payload, { gameAction: 'v_self_destruct', label: '', holdMs: 0 });

  p.change('gameAction', '__custom');
  assert.equal(p.$('row-custom').hidden, false);
  p.change('customAction', 'v_target_hail');
  p.change('label', 'Hail');
  await sleep(200);
  assert.deepEqual(p.lastOf('setSettings').payload, { gameAction: 'v_target_hail', label: 'Hail', holdMs: 0 });
});

test('the game link settings are shared and reach the plugin straight away', async () => {
  const p = openPanel('link');
  await sleep(10);
  p.receive({ event: 'didReceiveGlobalSettings', payload: { settings: { passphrase: '', port: 2950, gameFolder: '', debugLog: false } } });
  assert.equal(p.$('port').value, '2950');
  assert.equal(p.$('advanced').open, true);
  p.change('passphrase', '  typed-pass  ');
  await sleep(500);
  const saved = p.lastOf('setGlobalSettings');
  assert.deepEqual(saved, { event: 'setGlobalSettings', context: 'pi-uuid', payload: { passphrase: 'typed-pass', port: 2950, gameFolder: '', debugLog: false } });
  const told = p.lastOf('sendToPlugin');
  assert.equal(told.payload.type, 'globals');
  assert.equal(told.payload.settings.passphrase, 'typed-pass');
});

test("a pasted passphrase is saved without leaving the box, and a port the game can't use is not", async () => {
  const p = openPanel('link');
  await sleep(10);
  p.receive({ event: 'didReceiveGlobalSettings', payload: { settings: { passphrase: '', port: '', gameFolder: '', debugLog: false } } });
  const before = p.sent.length;
  p.typeInto('passphrase', 'pasted-pass');
  await sleep(600);
  assert.equal(p.sent.slice(before).filter((m) => m.event === 'setGlobalSettings').length, 0, 'not saved while typing may go on');
  await sleep(1500);
  assert.equal(p.lastOf('setGlobalSettings').payload.passphrase, 'pasted-pass');
  p.change('port', '80'); // below 1024: the game refuses it, so the default stays
  await sleep(500);
  assert.equal(p.lastOf('setGlobalSettings').payload.port, '');
  p.change('port', '2950');
  await sleep(500);
  assert.equal(p.lastOf('setGlobalSettings').payload.port, 2950);
});

test('the status box explains each link problem', async () => {
  const p = openPanel('link');
  await sleep(10);
  const status = (state, detail = '') => p.receive({ event: 'sendToPropertyInspector', payload: { type: 'status', link: { state, detail }, live: false, fromGame: false, actions: [] } });
  status('telemetry-off');
  assert.match(p.$('help').innerHTML, /Game Telemetry<\/b> to <b>Yes/);
  assert.equal(p.$('status-dot').className, 'dot amber');
  status('bad-passphrase', 'settings');
  assert.match(p.$('help').textContent, /typed below doesn't match/);
  status('bad-passphrase', 'profile LIVE');
  assert.match(p.$('help').textContent, /checks your game profile again every few seconds/);
  assert.match(p.$('help').textContent, /paste it in the box below/);
  status('stale');
  assert.match(p.$('status-text').textContent, /no new data for 5 seconds/);
  status('game-off');
  assert.match(p.$('status-text').textContent, /isn't running/);
  p.$('retry').click();
  assert.deepEqual(p.lastOf('sendToPlugin').payload, { type: 'retry' });
});
