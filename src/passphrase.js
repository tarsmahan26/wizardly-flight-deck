'use strict';
// Finds the telemetry passphrase that the game saves in the player's profile, so a player
// doesn't have to copy it by hand. The game writes it to
//   <StarCitizen>\<LIVE|PTU|EPTU>\USER\Client\<n>\Profiles\default\attributes.xml
// as <Attr name="GameTelemetryPassphrase" value="..."/>. The passphrase is never logged.

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const ATTRIBUTE = 'GameTelemetryPassphrase';
const CHANNELS = ['LIVE', 'PTU', 'EPTU', 'TECH-PREVIEW'];
const DEFAULT_INSTALL = 'C:\\Program Files\\Roberts Space Industries\\StarCitizen';

// Printable ASCII, 1 to 128 characters, no space at either end (the game's own rule).
function validPassphrase(value) {
  if (typeof value !== 'string') return false;
  if (value.length < 1 || value.length > 128) return false;
  if (value !== value.trim()) return false;
  return /^[\x20-\x7e]+$/.test(value);
}

function xmlUnescape(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_m, code) => {
    const lower = code.toLowerCase();
    if (lower === 'amp') return '&';
    if (lower === 'lt') return '<';
    if (lower === 'gt') return '>';
    if (lower === 'quot') return '"';
    if (lower === 'apos') return "'";
    const n = lower.startsWith('#x') ? parseInt(lower.slice(2), 16) : parseInt(lower.slice(1), 10);
    return Number.isFinite(n) ? String.fromCodePoint(n) : '';
  });
}

// Returns { found: string } | { missing: true } | { invalid: true }.
function passphraseIn(xml) {
  const tags = xml.match(/<Attr\b[^>]*>/g) || [];
  for (const tag of tags) {
    const name = /\bname\s*=\s*"([^"]*)"|\bname\s*=\s*'([^']*)'/.exec(tag);
    const n = name && (name[1] ?? name[2]);
    if (n !== ATTRIBUTE) continue;
    const value = /\bvalue\s*=\s*"([^"]*)"|\bvalue\s*=\s*'([^']*)'/.exec(tag);
    if (!value) return { missing: true };
    const v = xmlUnescape(value[1] ?? value[2]);
    if (v.trim() === '') return { missing: true };
    return validPassphrase(v) ? { found: v } : { invalid: true };
  }
  return { missing: true };
}

// A profile as text: UTF-8 as the game writes it, or UTF-16 if an editor saved it that way.
function readText(file) {
  const bytes = fs.readFileSync(file);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return bytes.subarray(2).toString('utf16le');
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return Buffer.from(bytes.subarray(2)).swap16().toString('utf16le');
  return bytes.toString('utf8').replace(/^\ufeff/, '');
}

// Case-insensitive child lookup, as Windows paths are.
function child(dir, name) {
  try {
    const hit = fs.readdirSync(dir).find((entry) => entry.toLowerCase() === name.toLowerCase());
    return hit ? path.join(dir, hit) : null;
  } catch {
    return null;
  }
}

function profileFiles(root) {
  const user = child(root, 'USER');
  const clients = user && child(user, 'Client');
  if (!clients) return [];
  let entries = [];
  try {
    entries = fs.readdirSync(clients);
  } catch {
    return [];
  }
  const files = [];
  for (const entry of entries) {
    const profiles = child(path.join(clients, entry), 'Profiles');
    const def = profiles && child(profiles, 'default');
    const file = def && child(def, 'attributes.xml');
    if (!file) continue;
    try {
      files.push({ file, mtime: fs.statSync(file).mtimeMs });
    } catch {
      // unreadable: skip
    }
  }
  files.sort((a, b) => b.mtime - a.mtime);
  return files.map((f) => f.file);
}

// Accepts the StarCitizen folder, a channel folder (LIVE) or the exe itself.
function rootsFromFolder(folder) {
  if (!folder) return [];
  let dir = folder.trim().replace(/^"|"$/g, '');
  if (/\.exe$/i.test(dir)) dir = path.dirname(path.dirname(dir));
  if (/[\\/]bin64[\\/]?$/i.test(dir)) dir = path.dirname(dir);
  if (child(dir, 'USER')) return [dir];
  return CHANNELS.map((c) => child(dir, c)).filter(Boolean);
}

function exists(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

// The running game's exe path, through PowerShell. Resolves null when the game isn't running.
// The answer is kept for a minute (10 seconds while no game runs), as PowerShell takes a
// moment to start.
const EXE_CACHE_MS = 60000;
const NO_EXE_CACHE_MS = 10000;
let exeCache = { at: 0, value: null };

function clearCache() {
  exeCache = { at: 0, value: null };
}

function runningGameExe() {
  if (process.platform !== 'win32') return Promise.resolve(null);
  const now = Date.now();
  const keep = exeCache.value ? EXE_CACHE_MS : NO_EXE_CACHE_MS;
  if (exeCache.at && now - exeCache.at < keep) return Promise.resolve(exeCache.value);
  const script =
    "Get-Process -Name StarCitizen,StarCitizenDev -ErrorAction SilentlyContinue | Sort-Object StartTime -Descending | Select-Object -First 1 -ExpandProperty Path";
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 8000 },
      (err, stdout) => {
        const line = err ? '' : String(stdout || '').trim().split(/\r?\n/)[0];
        const value = line && /\.exe$/i.test(line) ? line : null;
        exeCache = { at: Date.now(), value };
        resolve(value);
      },
    );
  });
}

// Is the game process running? Uses tasklist, which is quick. Null when unknown.
function isGameRunning() {
  if (process.platform !== 'win32') return Promise.resolve(null);
  return new Promise((resolve) => {
    execFile(
      'tasklist.exe',
      ['/FI', 'IMAGENAME eq StarCitizen.exe', '/FO', 'CSV', '/NH'],
      { windowsHide: true, timeout: 5000 },
      (err, stdout) => {
        if (err) return resolve(null);
        resolve(/starcitizen\.exe/i.test(String(stdout || '')));
      },
    );
  });
}

// Where to look. Each channel (LIVE, PTU...) keeps its own passphrase, so while the game runs
// only its own channel counts. Otherwise: the folder set in the settings, then the default
// install's channels.
async function candidateRoots({ gameFolder } = {}) {
  const roots = [];
  const add = (r) => {
    if (r && !roots.some((x) => x.toLowerCase() === r.toLowerCase())) roots.push(r);
  };
  if (process.env.FLIGHTDECK_GAME_ROOTS) {
    for (const r of process.env.FLIGHTDECK_GAME_ROOTS.split(path.delimiter)) add(r);
  }
  const exe = await runningGameExe();
  if (exe) {
    // A running game takes only its own channel's passphrase: never offer it another one.
    add(path.dirname(path.dirname(exe)));
    return roots;
  }
  for (const r of rootsFromFolder(gameFolder)) add(r);
  if (process.platform === 'win32') {
    for (const c of CHANNELS) {
      const dir = path.join(DEFAULT_INSTALL, c);
      if (exists(dir)) add(dir);
    }
  }
  return roots;
}

// Returns { passphrase, channel } or { reason: 'no-profile' | 'no-passphrase' | 'invalid' }.
async function findPassphrase(opts = {}) {
  const roots = await candidateRoots(opts);
  let sawProfile = false;
  let sawInvalid = false;
  for (const root of roots) {
    for (const file of profileFiles(root)) {
      let xml;
      try {
        xml = readText(file);
      } catch {
        continue;
      }
      sawProfile = true;
      const hit = passphraseIn(xml);
      if (hit.found) return { passphrase: hit.found, channel: path.basename(root) };
      if (hit.invalid) sawInvalid = true;
    }
  }
  if (!sawProfile) return { reason: 'no-profile' };
  return { reason: sawInvalid ? 'invalid' : 'no-passphrase' };
}

module.exports = {
  findPassphrase,
  candidateRoots,
  clearCache,
  passphraseIn,
  profileFiles,
  rootsFromFolder,
  validPassphrase,
  isGameRunning,
  runningGameExe,
};
