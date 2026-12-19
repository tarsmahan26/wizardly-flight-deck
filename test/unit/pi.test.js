'use strict';
// The settings panel, loaded in a simulated browser with a fake VSD Craft socket.
// Needs `npm run build` first (it uses the generated pi-data.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const { openPanel, sleep, PREFIX } = require('../lib/panel');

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

test('an edit is saved as typed even if the app sends the old settings meanwhile, and odd stored values are not shown', async () => {
  const p = openPanel('link');
  await sleep(10);
  p.receive({ event: 'didReceiveGlobalSettings', payload: { settings: { passphrase: 'old-pass', port: '', gameFolder: '', debugLog: false } } });
  p.change('passphrase', 'new-pass');
  p.receive({ event: 'didReceiveGlobalSettings', payload: { settings: { passphrase: 'old-pass', port: '', gameFolder: '', debugLog: false } } });
  await sleep(600);
  assert.equal(p.lastOf('setGlobalSettings').payload.passphrase, 'new-pass');
  assert.equal(p.lastOf('sendToPlugin').payload.settings.passphrase, 'new-pass');
  // A broken settings file: nothing odd lands in the boxes, so nothing odd is saved back.
  p.$('passphrase').blur();
  p.receive({ event: 'didReceiveGlobalSettings', payload: { settings: { passphrase: { a: 1 }, port: 99999, gameFolder: 42, debugLog: 'yes' } } });
  assert.equal(p.$('passphrase').value, '');
  assert.equal(p.$('port').value, '');
  assert.equal(p.$('gameFolder').value, '');
  assert.equal(p.$('debugLog').checked, false);
  p.receiveRaw('null'); // not an event: ignored
  p.receive({ event: 'didReceiveSettings', payload: { settings: 'not settings' } });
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
  const portReport = (port) => p.receive({ event: 'sendToPropertyInspector', payload: { type: 'status', link: { state: 'error', detail: 'not the game' }, port, live: false, fromGame: false, actions: [] } });
  portReport(2942);
  assert.equal(p.$('status-text').textContent, "Another app is using port 2942, so the plugin can't reach the game there.");
  assert.match(p.$('help').textContent, /Close the other app that uses port 2942/);
  assert.equal(p.$('status-dot').className, 'dot red');
  portReport(8080);
  assert.match(p.$('status-text').textContent, /port 8080/);
  assert.match(p.$('help').textContent, /Check the port under Advanced/);
  portReport({ evil: '<img src=x onerror=alert(1)>' }); // a broken report must not reach the page as HTML
  assert.match(p.$('status-text').textContent, /port 2942/);
  assert.doesNotMatch(p.$('help').innerHTML, /<img/);
  status('error', 'INTERNAL');
  assert.match(p.$('status-text').textContent, /link failed/);
  p.$('retry').click();
  assert.deepEqual(p.lastOf('sendToPlugin').payload, { type: 'retry' });
});
