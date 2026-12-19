'use strict';
// Tracks every key instance VSD Craft shows, draws each from the newest telemetry frame, and
// routes presses. A key is redrawn only when its picture changes, at most every 100 ms.

const log = require('../log');
const actionsTable = require('../actions');

const TYPES = {
  boost: require('./boost'),
  status: require('./status'),
  toggle: require('./toggle'),
  quantum: require('./quantum'),
  mode: require('./mode'),
  warnings: require('./warnings'),
  readout: require('./readout'),
  button: require('./button'),
  link: require('./link'),
};

const MIN_REDRAW_MS = 100;
const BLINK_MS = 500;

const FAIL_WORDS = {
  offline: 'OFFLINE',
  'not-allowed': 'NOT ALLOWED',
  'no-action': 'NO ACTION',
  FILTERED: 'NOT NOW',
  MAP_INACTIVE: 'NOT NOW',
  UNKNOWN_ACTION: 'UNKNOWN',
  HOLD_NOT_ALLOWED: 'NO HOLD',
  FAILED: 'FAILED',
  PERMISSION_DENIED: 'ACTIONS OFF',
  FAILED_PRECONDITION: 'ACTIONS OFF',
  UNIMPLEMENTED: 'ACTIONS OFF',
};

const has = (table, name) => typeof name === 'string' && Object.prototype.hasOwnProperty.call(table, name);

function typeOf(action) {
  const id = String(action || '').split('.').pop();
  return has(TYPES, id) ? id : null;
}

// A key's settings as VSD Craft stored them, checked against its type's defaults: a value of
// the wrong kind (from an old or broken settings file) falls back to the default.
function cleanSettings(mod, raw) {
  const given = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const out = { ...given };
  for (const [name, fallback] of Object.entries(mod.defaults)) {
    let value = given[name];
    if (typeof fallback === 'number' && typeof value === 'string' && value.trim() !== '') value = Number(value);
    const ok = typeof value === typeof fallback && (typeof value !== 'number' || Number.isFinite(value));
    out[name] = ok ? value : fallback;
  }
  return out;
}

// A key size VSD Craft reports, or the M18's 144 pixels.
const keySize = (value, fallback = 144) => {
  const n = Math.round(Number(value));
  return n >= 16 && n <= 1024 ? n : fallback;
};

class KeyManager {
  constructor({ host, telemetry }) {
    this.host = host;
    this.telemetry = telemetry;
    this.keys = new Map();
    this.timer = null;
    this.piContexts = new Map(); // context -> action, for open settings panels
  }

  start() {
    this.timer = setInterval(() => this.drawAll(), MIN_REDRAW_MS);
  }

  stop() {
    clearInterval(this.timer);
  }

  appear(msg) {
    const type = typeOf(msg.action);
    if (!type) return;
    const p = msg.payload || {};
    const mod = TYPES[type];
    const existing = this.keys.get(msg.context);
    // The same key slot may come back holding another action: start that key afresh.
    const same = existing && existing.type === type;
    if (existing && !same && existing.local.confirmTimer) clearTimeout(existing.local.confirmTimer);
    const key = same ? existing : { context: msg.context, action: msg.action, type, local: {}, lastSvg: '', lastAt: 0, w: existing && existing.w, h: existing && existing.h };
    key.settings = cleanSettings(mod, p.settings);
    key.w = keySize(p.width, key.w || 144);
    key.h = keySize(p.height, key.h || 144);
    key.lastSvg = '';
    this.keys.set(msg.context, key);
    this.host.setTitle(msg.context, '');
    this.draw(key, true);
  }

  disappear(msg) {
    const key = this.keys.get(msg.context);
    if (key && key.local.confirmTimer) clearTimeout(key.local.confirmTimer);
    this.keys.delete(msg.context);
  }

  settings(msg) {
    const key = this.keys.get(msg.context);
    const type = typeOf(msg.action);
    if (!key || (type && type !== key.type)) return this.appear(msg);
    const p = msg.payload || {};
    key.settings = cleanSettings(TYPES[key.type], p.settings);
    key.w = keySize(p.width, key.w);
    key.h = keySize(p.height, key.h);
    if (key.local.confirmTimer) clearTimeout(key.local.confirmTimer);
    key.local = {};
    this.draw(key, true);
  }

  view(key, now = Date.now()) {
    const t = this.telemetry;
    const state = t.status.state;
    const live = state === 'live';
    const stale = state === 'stale';
    return {
      now,
      tick: Math.floor(now / BLINK_MS) % 2 === 1,
      w: key.w,
      h: key.h,
      settings: key.settings,
      local: key.local,
      link: t.status,
      live,
      stale,
      hasFrame: (live || stale) && !!t.frame,
      frame: t.frame,
      dead: (live || stale) && t.dead,
      contract: t.contract,
      qtEtaSeen: !!(t.qt && t.qt.etaSeen),
      serverNow: t.serverNow(now),
      actionCount: t.actions.size,
      actionsBlocked: t.actionsBlocked,
      allowed: (name) => t.actions.size === 0 || t.actions.has(name),
    };
  }

  draw(key, force = false, now = Date.now()) {
    if (!force && now - key.lastAt < MIN_REDRAW_MS) return;
    let svg;
    try {
      svg = TYPES[key.type].render(this.view(key, now));
    } catch (err) {
      log.error('render failed for', key.type, err);
      return;
    }
    if (svg === key.lastSvg) return;
    key.lastSvg = svg;
    key.lastAt = now;
    this.host.setImage(key.context, svg);
  }

  drawAll() {
    const now = Date.now();
    for (const key of this.keys.values()) this.draw(key, false, now);
  }

  pressContext(key) {
    return {
      settings: key.settings,
      local: key.local,
      view: this.view(key),
      trigger: (name, holdMs, opts) => this.trigger(key, name, holdMs, opts),
      retryLink: () => {
        this.telemetry.forgetPassphrase();
        this.telemetry.kick();
        this.host.showOk(key.context);
      },
    };
  }

  // Sends a game action for a key press. Returns true, or a short word saying why not.
  async trigger(key, name, holdMs = 0, { quiet = false } = {}) {
    const res = await this.telemetry.trigger(name, holdMs);
    if (res.ok) return true;
    if (res.reason === 'too-fast' || res.status === 'RATE_LIMITED') return false;
    const word = (has(FAIL_WORDS, res.status) && FAIL_WORDS[res.status]) || (has(FAIL_WORDS, res.reason) && FAIL_WORDS[res.reason]) || 'FAILED';
    if (!quiet) this.host.showAlert(key.context);
    this.draw(key, true);
    return word;
  }

  async press(msg, kind) {
    const key = this.keys.get(msg.context);
    if (!key) return;
    const handler = TYPES[key.type][kind];
    if (!handler) return;
    if (msg.payload && msg.payload.settings) key.settings = cleanSettings(TYPES[key.type], msg.payload.settings);
    try {
      await handler(this.pressContext(key));
    } catch (err) {
      log.error('press failed for', key.type, err);
    }
    this.draw(key, true);
  }

  // What the settings panel shows about the game link and the game's action list.
  linkReport() {
    const t = this.telemetry;
    const list = t.actions.size
      ? [...t.actions.entries()].map(([name, a]) => ({ name, category: a.category, holdable: a.holdable }))
      : actionsTable.OFFLINE_LIST.flatMap(([category, names]) => names.map((name) => ({ name, category, holdable: actionsTable.HOLDABLE.has(name) })));
    return {
      type: 'status',
      link: t.status,
      port: t.port,
      live: t.status.state === 'live',
      fromGame: t.actions.size > 0,
      actionsBlocked: t.actionsBlocked,
      ship: t.frame && t.frame.vehicle && t.frame.vehicle.state ? t.frame.vehicle.state.name || '' : '',
      actions: list.map((a) => ({ ...a, label: actionsTable.labelFor(a.name), group: (has(actionsTable.GROUP_NAMES, a.category) && actionsTable.GROUP_NAMES[a.category]) || a.category || 'Other' })),
    };
  }

  piAppear(msg) {
    this.piContexts.set(msg.context, msg.action);
    this.host.sendToPropertyInspector(msg.context, msg.action, this.linkReport());
  }

  piDisappear(msg) {
    this.piContexts.delete(msg.context);
  }

  pushStatus() {
    for (const [context, action] of this.piContexts) this.host.sendToPropertyInspector(context, action, this.linkReport());
  }
}

module.exports = { KeyManager, TYPES, typeOf };
