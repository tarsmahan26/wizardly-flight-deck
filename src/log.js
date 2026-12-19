'use strict';
// A small file logger. VSD Craft ignores a plugin's console output, so the log goes to
// <plugin folder>/log/flightdeck.log. Secrets (the passphrase) are scrubbed from every line.

const fs = require('node:fs');
const path = require('node:path');

const MAX_BYTES = 1024 * 1024;
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

const state = {
  file: null,
  level: LEVELS.info,
  secrets: new Set(),
  echo: false,
};

function init({ dir, level = 'info', echo = false } = {}) {
  state.level = LEVELS[level] ?? LEVELS.info;
  state.echo = echo;
  if (!dir) return;
  try {
    fs.mkdirSync(dir, { recursive: true });
    state.file = path.join(dir, 'flightdeck.log');
  } catch {
    state.file = null;
  }
}

function setLevel(level) {
  state.level = LEVELS[level] ?? state.level;
}

// Anything registered here is replaced with *** before a line is written.
function addSecret(secret) {
  if (typeof secret === 'string' && secret.length >= 3) state.secrets.add(secret);
}

function scrub(text) {
  let out = text;
  for (const secret of state.secrets) out = out.split(secret).join('***');
  return out;
}

function stringify(part) {
  if (part instanceof Error) return part.stack || part.message;
  if (typeof part === 'string') return part;
  try {
    return JSON.stringify(part);
  } catch {
    return String(part);
  }
}

function rotate() {
  try {
    const { size } = fs.statSync(state.file);
    if (size < MAX_BYTES) return;
    fs.renameSync(state.file, state.file + '.1');
  } catch {
    // No file yet, or it cannot be rotated: keep appending.
  }
}

let writes = 0;
function write(level, parts) {
  if (LEVELS[level] < state.level) return;
  const line = scrub(`${new Date().toISOString()} ${level.toUpperCase()} ${parts.map(stringify).join(' ')}`);
  if (state.echo) process.stderr.write(line + '\n');
  if (!state.file) return;
  if (++writes % 200 === 0) rotate();
  try {
    fs.appendFileSync(state.file, line + '\n');
  } catch {
    // Logging must never take the plugin down.
  }
}

module.exports = {
  init,
  setLevel,
  addSecret,
  scrub,
  enabled: (level) => LEVELS[level] >= state.level,
  debug: (...p) => write('debug', p),
  info: (...p) => write('info', p),
  warn: (...p) => write('warn', p),
  error: (...p) => write('error', p),
};
