'use strict';
// Fuzz: random and hostile telemetry frames, game action lists, link states and key settings,
// through the real telemetry state and every key type. It fails on any exception, any render or
// press error in the log, and any picture that isn't clean SVG Tiny: broken markup, raw markup
// characters, characters XML can't hold, NaN / undefined / [object ...] / function text,
// non-numeric sizes, or a picture far too big.
//   node test/fuzz/frames.js [iterations=3000] [seed=1] [dir to save unique pictures]

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const log = require('../../src/log');
const { Telemetry } = require('../../src/telemetry');
const { KeyManager } = require('../../src/keys');
const fields = require('../../src/fields');
const { ShipSim } = require('../lib/sim');
const { overTheWire } = require('../lib/views');
const { lint } = require('../lib/svglint');
const { root } = require('../lib/wire');

const protobuf = require(require.resolve('protobufjs', { paths: [require.resolve('@grpc/proto-loader')] }));
const FRAME = root.lookupType('sc.game.telemetry.v1.TelemetryStreamResponse');

const ITERATIONS = Number(process.argv[2]) || 3000;
const SEED = Number(process.argv[3]) || 1;
const DUMP = process.argv[4] || '';

// ---- A seeded random source, so a failure can be replayed --------------------------------
let seed = SEED >>> 0;
function rng() {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (list) => list[Math.floor(rng() * list.length)];
const chance = (p) => rng() < p;

// ---- Hostile values (no NaN / undefined / null / Infinity words in the strings, so any such
// word on a key is the plugin's own doing) ----------------------------------------------
const STRINGS = [
  '', ' ', 'Aegis Gladius', 'RSI Perseus', 'Drake Cutlass Black', 'A'.repeat(300), 'W'.repeat(6000),
  'Ünïcödé Shïp', '星际公民 号', 'مرحبا بالعالم', '🚀🧙\u200d♂️✨', 'e\u0301\u0301\u0301\u0301', 'zero\u200bwidth\u2060join',
  'ctrl\u0000\u0007\u001b\u007f\u0085', 'lone \ud800 surrogate', 'tail \udfff', '\ufffe\uffff', '<b>bold</b> & "quotes" \'apos\'',
  ']]><![CDATA[x', '&amp;&lt;&#x26;&#0;', '{{x}} ${y} %s %n', '\n\t\r', 'Port Olisar\nLine 2', '   padded   ',
  '\u202eRTL override', 'Ⅻ ﬁ ＷＩＤＥ', '<svg onload=x>', '"><text>', '\\u0000', 'x\u2028y\u2029z', 'Squad #ABC123', 'fill="#ff0000"',
];
const FLOATS = [0, -0, 1, -1, 0.5, 0.999, 0.9999, 0.99999, 1.0000001, 2, -2, 1e-9, 1e-300, 123.456, 1e6, 1e9, 1e15, 1e21, 1e300, -1e300, Number.MAX_VALUE, Number.MIN_VALUE, NaN, Infinity, -Infinity];
const INTS = [0, 1, -1, 2, 3, 7, 42, 99, 255, 65535, 2147483647, -2147483648, 4294967295];
const NOW = Date.now();
const LONGS = [0, 1, -1, 1e12, NOW, NOW + 25 * 60e3, NOW - 60e3, NOW + 86400e3 * 400, NOW - 86400e3 * 365, 2 ** 53 - 1, -(2 ** 53), 9.2e18];
const KEYS_HOSTILE = ['constructor', '__proto__', 'toString', 'hasOwnProperty', '', 'nope', '0', 'valueOf'];

function randFloat() {
  if (chance(0.5)) return pick(FLOATS);
  const scale = pick([1, 1, 10, 100, 1000, 1e5, 1e8]);
  return (chance(0.2) ? -1 : 1) * rng() * scale;
}

// ---- Random messages from the real schema ------------------------------------------------
function genValue(field, depth) {
  const rt = field.resolvedType;
  if (rt instanceof protobuf.Type) return genMessage(rt, depth + 1);
  if (rt instanceof protobuf.Enum) {
    const names = Object.keys(rt.values);
    if (chance(0.1)) return pick([99, 1234, -1, 7]); // a state newer than this plugin (raw mode)
    return pick(names);
  }
  switch (field.type) {
    case 'double':
    case 'float':
      return randFloat();
    case 'bool':
      return chance(0.5);
    case 'string':
      return pick(STRINGS);
    case 'bytes':
      return Buffer.from(Array.from({ length: Math.floor(rng() * 8) }, () => Math.floor(rng() * 256)));
    case 'int64':
    case 'uint64':
    case 'sint64':
    case 'fixed64':
    case 'sfixed64':
      return chance(0.6) ? pick(LONGS) : Math.floor(rng() * 1e13);
    default:
      return chance(0.6) ? pick(INTS) : Math.floor(rng() * 1000) - 100;
  }
}

function genField(field, depth) {
  if (field.map) {
    const out = {};
    for (let i = Math.floor(rng() * 3); i > 0; i--) out[pick(STRINGS.slice(0, 8)) || 'k'] = genValue(field, depth);
    return out;
  }
  if (field.repeated) {
    const n = chance(0.04) ? 40 : Math.floor(rng() * 4);
    return Array.from({ length: n }, () => genValue(field, depth));
  }
  return genValue(field, depth);
}

function genMessage(type, depth = 0) {
  const out = {};
  const present = depth > 6 ? 0.15 : 0.6;
  const inOneof = new Set();
  for (const oneof of type.oneofsArray) {
    for (const f of oneof.fieldsArray) inOneof.add(f.name);
    if (oneof.fieldsArray.length === 1) {
      if (chance(present)) out[oneof.fieldsArray[0].name] = genField(oneof.fieldsArray[0], depth);
    } else if (chance(0.7)) {
      const f = pick(oneof.fieldsArray);
      out[f.name] = genField(f, depth);
    }
  }
  for (const field of type.fieldsArray) {
    if (inOneof.has(field.name)) continue;
    if (chance(present)) out[field.name] = genField(field, depth);
  }
  return out;
}

// ---- Realistic frames, then mutated ------------------------------------------------------
function baseFrame() {
  const sim = new ShipSim({ clockSkewMs: pick([0, -90000, 3e5]) });
  const s = sim.ship;
  switch (Math.floor(rng() * 8)) {
    case 1:
      Object.assign(s, { shields: 0.18, faces: [0.1, 0.5, 0, 0.3], health: 0.42, h2: 0.15, qt: 0.4, speed: 212, landed: false, gear: 'RETRACTED' });
      s.boost = { engaged: true, output: 1, reserves: 0.35, critical: chance(0.5) };
      Object.assign(s.annunciators, { shld: 'MAJOR_FLASHING', hit: 'MAJOR_ON', thr: 'MINOR_ON', misl: 'MINOR_FLASHING' });
      sim.player.crime = 3;
      break;
    case 2:
      s.quantum = { state: 'TRAVELING', spool: 1, calibration: 1, eta: pick([73.2, 0, -1, 0.2, undefined]), distance: pick([3.4e10, undefined]), dest: pick(STRINGS) };
      s.mode = 'NAVIGATION';
      break;
    case 3:
      s.quantum = { state: pick(['ALIGNING', 'COOLDOWN', 'IDLE']), spool: rng(), calibration: rng(), dest: pick(STRINGS) };
      s.mode = pick(['NAVIGATION', 'SCM', 'STEALTH', 'UNSPECIFIED']);
      break;
    case 4:
      sim.inShip = false;
      break;
    case 5:
      sim.inGame = false;
      break;
    case 6:
      sim.die();
      break;
    default:
      s.name = pick(STRINGS);
  }
  sim.tick(Math.floor(rng() * 5000));
  return sim.frame();
}

// Every message node in a frame, with its schema type.
function nodes(obj, type, out = []) {
  out.push({ obj, type });
  for (const [k, v] of Object.entries(obj)) {
    const field = type.fields[k];
    if (!field || !(field.resolvedType instanceof protobuf.Type) || v === null || typeof v !== 'object') continue;
    if (Array.isArray(v)) v.forEach((item) => item && typeof item === 'object' && nodes(item, field.resolvedType, out));
    else nodes(v, field.resolvedType, out);
  }
  return out;
}

function mutate(frame) {
  const all = nodes(frame, FRAME);
  for (let i = 1 + Math.floor(rng() * 6); i > 0; i--) {
    const { obj, type } = pick(all);
    const field = pick(type.fieldsArray);
    const roll = rng();
    if (roll < 0.25) delete obj[field.name];
    else if (roll < 0.9) obj[field.name] = genField(field, 3);
    else if (field.resolvedType instanceof protobuf.Type && !field.repeated) obj[field.name] = {}; // present but empty
  }
  return frame;
}

// ---- The plugin, with a host that keeps the pictures --------------------------------------
const problems = new Map(); // kind -> { count, example }
function problem(kind, example) {
  const p = problems.get(kind) || { count: 0, example };
  p.count += 1;
  problems.set(kind, p);
}

const logged = [];
for (const level of ['error', 'warn']) {
  const original = log[level];
  log[level] = (...parts) => {
    logged.push(parts.map((x) => (x && x.stack) || String(x)).join(' '));
    return original(...parts);
  };
}

const pictures = [];
const host = {
  setImage: (context, svg) => pictures.push({ context, svg }),
  setTitle() {},
  showAlert() {},
  showOk() {},
  sendToPropertyInspector() {},
};

const telemetry = new Telemetry({ getConfig: () => ({}) });
const results = [
  { ok: true, status: 'OK' },
  { ok: false, reason: 'offline' },
  { ok: false, reason: 'not-allowed' },
  { ok: false, reason: 'too-fast' },
  { ok: false, status: 'FILTERED' },
  { ok: false, status: 'MAP_INACTIVE' },
  { ok: false, status: 'RATE_LIMITED' },
  { ok: false, status: 'HOLD_NOT_ALLOWED' },
  { ok: false, status: 'UNKNOWN' },
  { ok: false, status: 'SOMETHING_NEW' },
  { ok: false, reason: 'error', status: 'PERMISSION_DENIED' },
  { ok: false, reason: 'error', status: 'DEADLINE_EXCEEDED' },
];
telemetry.trigger = async () => pick(results);
const km = new KeyManager({ host, telemetry });

const HOSTILE_SETTINGS = [...KEYS_HOSTILE, null, 42, true, {}, [], 'W'.repeat(500)];
const OPTIONS = {
  boost: [{}],
  status: Object.keys(fields.STATUS).map((field) => ({ field })),
  toggle: fields.TOGGLES.map((t) => ({ field: t.id })),
  quantum: ['toggle', 'mode', 'none'].map((press) => ({ press })),
  mode: ['cycle', 'nav', 'scm', 'none'].map((press) => ({ press })),
  warnings: [{ lamp: 'all' }, ...fields.LAMPS.map((l) => ({ lamp: l.id }))],
  readout: fields.READOUTS.map((r) => ({ field: r.id })),
  button: [
    { gameAction: 'v_flightready' },
    { gameAction: 'v_self_destruct' },
    { gameAction: 'v_invoke_ping', holdMs: 2000 },
    ...STRINGS.map((label) => ({ gameAction: 'v_atc_request', label })),
    ...HOSTILE_SETTINGS.map((gameAction) => ({ gameAction, label: '' })),
    ...[-1, 1e12, 'abc', '500', NaN, null, {}].map((holdMs) => ({ gameAction: 'v_invoke_ping', holdMs })),
  ],
  link: [{}],
};
// Settings a broken or hostile settings file could hold.
for (const type of ['status', 'toggle', 'readout']) for (const v of HOSTILE_SETTINGS) OPTIONS[type].push({ field: v });
for (const type of ['quantum', 'mode']) for (const v of HOSTILE_SETTINGS) OPTIONS[type].push({ press: v });
for (const v of HOSTILE_SETTINGS) OPTIONS.warnings.push({ lamp: v });

const SIZES = [144, 144, 144, 96, 72, 112, 200, 0, -1, 1e9, 'abc', null, 200.5, '"><x'];
let contextCount = 0;
for (const [type, list] of Object.entries(OPTIONS)) {
  for (const settings of list) {
    const context = `ctx${contextCount++}`;
    const payload = { settings };
    if (chance(0.2)) {
      payload.width = pick(SIZES);
      payload.height = payload.width;
    }
    try {
      km.appear({ context, action: `com.wizardlygaming.streamdock.flightdeck.${type}`, payload });
    } catch (err) {
      problem(`appear threw (${type})`, { settings, err: err.stack });
    }
  }
}
// Settings that aren't an object at all.
for (const settings of ['text', 42, ['a'], null]) {
  try {
    km.appear({ context: `ctx${contextCount++}`, action: 'com.wizardlygaming.streamdock.flightdeck.readout', payload: { settings } });
  } catch (err) {
    problem('appear threw (settings not an object)', { settings, err: err.stack });
  }
}

const LINK_STATES = ['live', 'live', 'live', 'stale', 'starting', 'game-off', 'telemetry-off', 'no-passphrase', 'bad-passphrase', 'connecting', 'waiting', 'error', 'something-new'];
const DETAILS = ['', 'not the game', 'settings', 'profile LIVE', 'INTERNAL', ...STRINGS.slice(0, 12)];

function randomActions() {
  if (chance(0.3)) return new Map();
  const names = ['v_flightready', 'v_lights', 'v_toggle_landing_system', 'v_invoke_ping', 'v_self_destruct', ...KEYS_HOSTILE, ...STRINGS.slice(0, 10)];
  return new Map(names.filter(() => chance(0.6)).map((n) => [n, { category: pick(['vehicle', 'ifcs', 'constructor', '', ...STRINGS.slice(0, 6)]), holdable: chance(0.3) }]));
}

// ---- Checks on one picture ---------------------------------------------------------------
const NUMERIC_ATTRS = ['x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'font-size', 'stroke-width', 'opacity', 'fill-opacity', 'stroke-opacity'];
const BAD_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const unescape = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (m, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[e]);

function checkPicture(svg, where) {
  if (typeof svg !== 'string') return problem('picture is not text', where);
  if (svg.length > 32768) problem('picture over 32 KB', { ...where, length: svg.length });
  for (const p of lint(svg)) problem(`lint: ${p}`, { ...where, svg: svg.slice(0, 400) });
  if (BAD_CHARS.test(svg)) problem('character XML cannot hold', { ...where, at: JSON.stringify(svg.match(BAD_CHARS)[0]) });
  if (/&(?!(?:amp|lt|gt|quot|#39);)/.test(svg)) problem('bare & in the markup', where);
  for (const m of svg.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)) {
    const text = unescape(m[1]);
    if (/NaN|undefined|Infinity|\[object |function |=>|null/.test(text)) problem('junk word on a key', { ...where, text, contract: telemetry.contract });
    if (text.length > 40) problem('text over 40 characters', { ...where, text: text.slice(0, 60) });
    if (/rgb\(/.test(text)) problem('a name on a key was turned into a colour', { ...where, text });
  }
  for (const m of svg.matchAll(/\s([a-z-]+)="([^"]*)"/g)) {
    if (!NUMERIC_ATTRS.includes(m[1])) continue;
    const n = Number(m[2]);
    if (!Number.isFinite(n)) problem(`attribute ${m[1]} is not a number`, { ...where, value: m[2] });
    else if (m[1] === 'font-size' && (n < 8 || n > 90)) problem('font size out of range', { ...where, value: n });
    else if ((m[1] === 'width' || m[1] === 'height') && (n < 0 || n > 4096)) problem(`${m[1]} out of range`, { ...where, value: n });
  }
}

// ---- Run ---------------------------------------------------------------------------------
const saved = new Set();
if (DUMP) fs.mkdirSync(DUMP, { recursive: true });
let wireFrames = 0;
let rawFrames = 0;
let wireRefused = 0;
let renders = 0;
let presses = 0;
const started = process.hrtime.bigint();

(async () => {
  for (let i = 0; i < ITERATIONS; i++) {
    let frame = chance(0.5) ? mutate(baseFrame()) : genMessage(FRAME);
    if (chance(0.75)) {
      try {
        frame = overTheWire(frame);
        wireFrames += 1;
      } catch {
        wireRefused += 1; // protobufjs won't encode some raw values; the game can't send them either
        frame = genMessage(FRAME);
        try {
          frame = overTheWire(frame);
          wireFrames += 1;
        } catch {
          rawFrames += 1;
        }
      }
    } else rawFrames += 1;

    try {
      telemetry.onFrame(frame);
    } catch (err) {
      problem('telemetry.onFrame threw', { iteration: i, err: err.stack.split('\n').slice(0, 4).join(' | ') });
      continue;
    }
    if (chance(0.15)) telemetry.setStatus(pick(LINK_STATES), pick(DETAILS));
    else if (telemetry.state.state !== 'live') telemetry.setStatus('live');
    if (chance(0.1)) telemetry.deadSince = chance(0.5) ? Date.now() : 0;
    if (chance(0.1)) {
      telemetry.actions = randomActions();
      telemetry.actionsBlocked = chance(0.2);
    }
    try {
      telemetry.checkStale();
    } catch (err) {
      problem('telemetry.checkStale threw', { err: err.stack });
    }

    const now = Date.now() + Math.floor(rng() * 600000);
    pictures.length = 0;
    for (const key of km.keys.values()) {
      km.draw(key, true, now);
      renders += 1;
    }
    for (const { context, svg } of pictures) {
      const key = km.keys.get(context);
      const where = { iteration: i, type: key.type, settings: key.settings };
      checkPicture(svg, where);
      if (DUMP && saved.size < 4000) {
        const h = crypto.createHash('sha1').update(svg).digest('hex').slice(0, 16);
        if (!saved.has(h)) {
          saved.add(h);
          fs.writeFileSync(path.join(DUMP, `${key.type}-${h}.svg`), svg);
        }
      }
    }

    // Some presses, with the game answering at random.
    if (chance(0.3)) {
      const list = [...km.keys.values()];
      for (let n = 0; n < 5; n++) {
        const key = pick(list);
        presses += 1;
        await km.press({ context: key.context, payload: chance(0.1) ? { settings: pick([{}, { field: 'constructor' }, 'x']) } : {} }, pick(['keyDown', 'keyUp']));
      }
      pictures.length = 0;
    }

    for (const line of logged.splice(0)) problem(line.includes('render failed') ? 'render failed' : line.includes('press failed') ? 'press failed' : 'logged warning or error', { iteration: i, line: line.slice(0, 500) });
  }

  for (const key of km.keys.values()) if (key.local.confirmTimer) clearTimeout(key.local.confirmTimer);
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  console.log(`fuzz seed ${SEED}: ${ITERATIONS} frames (${wireFrames} over the wire, ${rawFrames} raw, ${wireRefused} refused by the encoder), ${km.keys.size} keys, ${renders} renders, ${presses} presses, ${(ms / 1000).toFixed(1)} s, ${((ms * 1000) / renders).toFixed(0)} us per render`);
  if (DUMP) console.log(`saved ${saved.size} unique pictures to ${DUMP}`);
  if (!problems.size) {
    console.log('no problems');
    return;
  }
  for (const [kind, { count, example }] of problems) {
    console.log(`PROBLEM x${count}: ${kind}\n   e.g. ${JSON.stringify(example).slice(0, 700)}`);
  }
  process.exitCode = 1;
})();
