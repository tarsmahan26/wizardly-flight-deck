'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const p = require('../../src/passphrase');

const xml = (value) => `<?xml version="1.0"?>\n<Attributes Version="1">\n <Attr name="AudioMusicVolume" value="0.5"/>\n <Attr name="GameTelemetryPassphrase" value="${value}"/>\n</Attributes>\n`;

test('the passphrase is read from the profile attributes', () => {
  assert.deepEqual(p.passphraseIn(xml('k7-Hk&amp;2!x')), { found: 'k7-Hk&2!x' });
  assert.deepEqual(p.passphraseIn(xml('')), { missing: true });
  assert.deepEqual(p.passphraseIn('<Attributes><Attr name="Other" value="x"/></Attributes>'), { missing: true });
  assert.deepEqual(p.passphraseIn(xml(' padded ')), { invalid: true });
  assert.deepEqual(p.passphraseIn("<Attr value='single' name='GameTelemetryPassphrase'/>"), { found: 'single' });
});

test('the passphrase rule matches the game', () => {
  assert.ok(p.validPassphrase('abc DEF 123 !@#'));
  assert.ok(!p.validPassphrase(' lead'));
  assert.ok(!p.validPassphrase('x'.repeat(129)));
  assert.ok(!p.validPassphrase('tab\there'));
  assert.ok(!p.validPassphrase('caf\u00e9'));
});

function makeGame(root, channel, entries) {
  for (const [client, value, ageMs] of entries) {
    const dir = path.join(root, channel, 'USER', 'Client', client, 'Profiles', 'default');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'attributes.xml');
    fs.writeFileSync(file, xml(value));
    const t = new Date(Date.now() - ageMs);
    fs.utimesSync(file, t, t);
  }
}

test('the newest profile wins, and folder names are matched in any case', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fd-sc-'));
  makeGame(root, 'LIVE', [['0', 'old-pass', 60000], ['1', 'new-pass', 1000]]);
  fs.renameSync(path.join(root, 'LIVE', 'USER'), path.join(root, 'LIVE', 'user'));
  const roots = p.rootsFromFolder(root);
  assert.equal(roots.length, 1);
  const files = p.profileFiles(roots[0]);
  assert.equal(files.length, 2);
  const found = await p.findPassphrase({ gameFolder: root });
  assert.deepEqual(found, { passphrase: 'new-pass', channel: 'LIVE' });
});

test('the game folder can be given as the exe, Bin64 or the channel folder', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fd-sc-'));
  makeGame(root, 'PTU', [['0', 'ptu-pass', 0]]);
  const channel = path.join(root, 'PTU');
  assert.deepEqual(p.rootsFromFolder(channel), [channel]);
  assert.deepEqual(p.rootsFromFolder(path.join(channel, 'Bin64')), [channel]);
  assert.deepEqual(p.rootsFromFolder(path.join(channel, 'Bin64', 'StarCitizen.exe')), [channel]);
  assert.deepEqual(p.rootsFromFolder(`"${root}"`), [channel]);
});

test('a missing profile and a missing passphrase are told apart', async () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'fd-sc-'));
  assert.deepEqual(await p.findPassphrase({ gameFolder: empty }), { reason: 'no-profile' });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fd-sc-'));
  makeGame(root, 'LIVE', [['0', '', 0]]);
  assert.deepEqual(await p.findPassphrase({ gameFolder: root }), { reason: 'no-passphrase' });
});
