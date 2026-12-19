'use strict';
// The Windows-only parts of finding the passphrase, run as if on Windows: Windows paths
// (path.win32), a fake C: and D: drive, and PowerShell and tasklist answering as they do there.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const FILE = require.resolve('../../src/passphrase');

// A fake drive tree under a temp folder: C:\a\b lives at <tmp>/C/a/b.
function fakeDrives() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fd-win-'));
  const real = (p) => {
    const m = /^([A-Za-z]):[\\/]?(.*)$/.exec(String(p));
    if (!m) throw Object.assign(new Error(`not a Windows path: ${p}`), { code: 'ENOENT' });
    return path.join(root, m[1].toUpperCase(), ...m[2].split(/[\\/]+/).filter(Boolean));
  };
  const fakeFs = {
    readdirSync: (p, ...rest) => fs.readdirSync(real(p), ...rest),
    statSync: (p, ...rest) => fs.statSync(real(p), ...rest),
    readFileSync: (p, ...rest) => fs.readFileSync(real(p), ...rest),
    existsSync: (p) => {
      try {
        return fs.existsSync(real(p));
      } catch {
        return false;
      }
    },
  };
  const write = (winPath, text, encoding = 'utf8') => {
    const file = real(winPath);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof text === 'string' ? Buffer.from(text, encoding) : text);
  };
  return { root, fakeFs, write };
}

// Loads the passphrase finder with Windows paths, the fake drives and a fake execFile.
function loadAsWindows(fakeFs, execFile) {
  const originalLoad = Module._load;
  Module._load = function load(request, parent, ...rest) {
    if (parent && parent.filename === FILE) {
      if (request === 'node:path' || request === 'path') return path.win32;
      if (request === 'node:fs' || request === 'fs') return fakeFs;
      if (request === 'node:child_process' || request === 'child_process') return { execFile };
    }
    return originalLoad.call(this, request, parent, ...rest);
  };
  delete require.cache[FILE];
  try {
    return require(FILE);
  } finally {
    Module._load = originalLoad;
    delete require.cache[FILE];
  }
}

async function asWindows(fn) {
  const saved = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: 'win32' });
  const env = process.env.FLIGHTDECK_GAME_ROOTS;
  delete process.env.FLIGHTDECK_GAME_ROOTS;
  try {
    return await fn();
  } finally {
    Object.defineProperty(process, 'platform', saved);
    if (env !== undefined) process.env.FLIGHTDECK_GAME_ROOTS = env;
  }
}

const profile = (pass) => `<?xml version="1.0"?>\r\n<Attributes Version="1">\r\n <Attr name="GameTelemetryPassphrase" value="${pass}"/>\r\n</Attributes>\r\n`;
const DEFAULT = 'C:\\Program Files\\Roberts Space Industries\\StarCitizen';

// execFile that answers like Windows: PowerShell gives the running game's exe (or nothing),
// tasklist gives a CSV line (or its "no tasks" notice).
function windowsExec({ exe = '', tasklist = 'INFO: No tasks are running which match the specified criteria.\r\n', powershellMissing = false, calls = [] } = {}) {
  return (file, args, opts, cb) => {
    calls.push(file);
    setImmediate(() => {
      if (file === 'powershell.exe') {
        if (powershellMissing) return cb(Object.assign(new Error('spawn powershell.exe ENOENT'), { code: 'ENOENT' }), '', '');
        return cb(null, exe ? exe + '\r\n' : '', '');
      }
      if (file === 'tasklist.exe') {
        if (tasklist instanceof Error) return cb(tasklist, '', '');
        return cb(null, tasklist, '');
      }
      return cb(Object.assign(new Error('unexpected ' + file), { code: 'ENOENT' }), '', '');
    });
  };
}

test('Windows: the passphrase is found in the default install, CRLF and a BOM included', async () => {
  const { fakeFs, write } = fakeDrives();
  write(`${DEFAULT}\\LIVE\\USER\\Client\\0\\Profiles\\default\\attributes.xml`, '\ufeff' + profile('Live-Pass_1'));
  const calls = [];
  const p = loadAsWindows(fakeFs, windowsExec({ calls }));
  await asWindows(async () => {
    assert.deepEqual(await p.findPassphrase({}), { passphrase: 'Live-Pass_1', channel: 'LIVE' });
  });
  assert.ok(calls.includes('powershell.exe'), 'asked PowerShell which game runs');
});

test('Windows: a running game in another library takes only its own channel', async () => {
  const { fakeFs, write } = fakeDrives();
  write(`${DEFAULT}\\LIVE\\USER\\Client\\0\\Profiles\\default\\attributes.xml`, profile('Live-Pass_1'));
  write('D:\\Games\\RSI\\StarCitizen\\PTU\\user\\client\\0\\profiles\\Default\\Attributes.xml', profile('Ptu-Pass_2'));
  const p = loadAsWindows(fakeFs, windowsExec({ exe: 'D:\\Games\\RSI\\StarCitizen\\PTU\\Bin64\\StarCitizen.exe' }));
  await asWindows(async () => {
    assert.deepEqual(await p.findPassphrase({}), { passphrase: 'Ptu-Pass_2', channel: 'PTU' });
  });
});

test('Windows: with no PowerShell, the game folder setting and the default install are used', async () => {
  const { fakeFs, write } = fakeDrives();
  write('E:\\Star Citizen Jörg\\StarCitizen\\EPTU\\USER\\Client\\0\\Profiles\\default\\attributes.xml', profile('Eptu-Pass_3'));
  write(`${DEFAULT}\\LIVE\\USER\\Client\\0\\Profiles\\default\\attributes.xml`, profile('Live-Pass_1'));
  const p = loadAsWindows(fakeFs, windowsExec({ powershellMissing: true }));
  await asWindows(async () => {
    // The folder as people paste it: in quotes, pointing at the exe.
    const found = await p.findPassphrase({ gameFolder: ' "E:\\Star Citizen Jörg\\StarCitizen\\EPTU\\Bin64\\StarCitizen.exe" ' });
    assert.deepEqual(found, { passphrase: 'Eptu-Pass_3', channel: 'EPTU' });
    assert.deepEqual(await p.findPassphrase({}), { passphrase: 'Live-Pass_1', channel: 'LIVE' });
    assert.deepEqual(p.rootsFromFolder('E:\\Star Citizen Jörg\\StarCitizen'), ['E:\\Star Citizen Jörg\\StarCitizen\\EPTU']);
    assert.deepEqual(p.rootsFromFolder('E:\\Star Citizen Jörg\\StarCitizen\\EPTU\\Bin64\\'), ['E:\\Star Citizen Jörg\\StarCitizen\\EPTU']);
  });
});

test('Windows: a profile saved as UTF-16 is read too', async () => {
  const { fakeFs, write } = fakeDrives();
  write(`${DEFAULT}\\LIVE\\USER\\Client\\0\\Profiles\\default\\attributes.xml`, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(profile('Wide-Pass_4'), 'utf16le')]));
  const p = loadAsWindows(fakeFs, windowsExec());
  await asWindows(async () => {
    assert.deepEqual(await p.findPassphrase({}), { passphrase: 'Wide-Pass_4', channel: 'LIVE' });
  });
});

test('Windows: tasklist answers are read in any language, and a failure means "not known"', async () => {
  const { fakeFs } = fakeDrives();
  const run = async (tasklist) => asWindows(() => loadAsWindows(fakeFs, windowsExec({ tasklist })).isGameRunning());
  assert.equal(await run('"StarCitizen.exe","18232","Console","1","9,812,344 K"\r\n'), true);
  assert.equal(await run('INFO: No tasks are running which match the specified criteria.\r\n'), false);
  assert.equal(await run('INFORMATION: Es werden keine Aufgaben mit den angegebenen Kriterien ausgeführt.\r\n'), false);
  assert.equal(await run('Informations : aucune tâche en service ne correspond aux critères spécifiés.\r\n'), false);
  assert.equal(await run(Object.assign(new Error('Access is denied.'), { code: 1 })), null);
});
