'use strict';
// The link to Star Citizen's local telemetry service (gRPC, 127.0.0.1:2942 by default).
// It finds the passphrase, connects, streams frames (about 20 a second), reconnects after a
// failure, and sends game actions when the player presses a key.

const { EventEmitter } = require('node:events');
const net = require('node:net');
const grpc = require('@grpc/grpc-js');
const protoLoader = require('@grpc/proto-loader');
const descriptor = require('./telemetry.descriptor.json');
const passphrases = require('./passphrase');
const log = require('./log');

const PROTO_OPTIONS = { keepCase: true, longs: Number, enums: String, defaults: false, oneofs: true };
const packageDefinition = protoLoader.fromJSON(descriptor, PROTO_OPTIONS);
const v1 = grpc.loadPackageDefinition(packageDefinition).sc.game.telemetry.v1;

const RPC_TIMEOUT_MS = 5000;
const STALE_AFTER_MS = 5000; // no new frame for this long while in play reads STALE
const DROP_AFTER_MS = 20000; // no frames at all for this long: reconnect
const DEAD_TIMEOUT_MS = 30000; // the death border clears by itself after this long
const MAX_MESSAGE_BYTES = 1024 * 1024;
const SAME_ACTION_GAP_MS = 220; // the game rate-limits the same action within 200 ms
const BACKOFF_MS = [1000, 2000, 4000, 8000, 16000, 30000];
const LAUNCH_FAST_RETRY_MS = 2000;
const LAUNCH_FAST_WINDOW_MS = 3 * 60 * 1000;
// A closed port this soon after the game starts means "still starting", not "telemetry off"
// (CIG's own Stream Deck plugin waits 3 minutes too). Tests shorten it.
const LAUNCH_GRACE_MS = Number(process.env.FLIGHTDECK_LAUNCH_GRACE_MS) || 3 * 60 * 1000;
const REJECTED_POLL_MS = 3000; // how often to look for a new passphrase after the game refused one
const BUSY_WAIT_MS = 1500; // the game refuses every call for about 1 s after bad passphrases
// The port answers, but nothing on it speaks gRPC, for this long: another app has the port.
// (The game can do this for a moment while its service starts.) Tests shorten it.
const NOT_GAME_AFTER_MS = Number(process.env.FLIGHTDECK_NOT_GAME_MS) || 30 * 1000;

function shortEnum(value, prefix) {
  if (value === undefined) return 'UNSPECIFIED'; // proto3 leaves the zero member out
  if (typeof value !== 'string') return 'UNKNOWN'; // a number: a state newer than this plugin
  return value.startsWith(prefix) ? value.slice(prefix.length) : value;
}

// In the menus, on a loading screen or with the pause menu open, a still frame is expected.
function inPlay(frame) {
  const game = frame && frame.game;
  if (!game) return true;
  return !game.menu_open && game.state === 'GAME_STATE_IN_GAME';
}

function tcpOpen(host, port, timeoutMs = 1500) {
  return new Promise((resolve) => {
    let socket;
    try {
      socket = net.connect({ host, port });
    } catch {
      resolve(false); // a port number out of range
      return;
    }
    const done = (open) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

function unary(client, method, request, metadata) {
  return new Promise((resolve, reject) => {
    const deadline = new Date(Date.now() + RPC_TIMEOUT_MS);
    client[method](request, metadata, { deadline }, (err, response) => {
      if (err) reject(err);
      else resolve(response);
    });
  });
}

const codeName = (code) => Object.keys(grpc.status).find((k) => grpc.status[k] === code) || String(code);

// grpc-js writes these details itself when no gRPC server answered: the app on the port speaks
// something else (a web server, say), or hung up. The game's own UNAVAILABLE ("no passphrase
// yet") comes from the game and reads differently.
function noGrpcServer(err) {
  const details = err && typeof err.details === 'string' ? err.details : '';
  return /^(?:No connection established|Received HTTP status code)/.test(details);
}

class Telemetry extends EventEmitter {
  // getConfig() returns { host, port, passphrase, gameFolder }; a blank passphrase means "find it".
  constructor({ getConfig }) {
    super();
    this.getConfig = getConfig;
    this.state = { state: 'starting', detail: '' };
    this.frame = null;
    this.frameAt = 0;
    this.freshAt = 0; // when the frame number last moved on (or the game was in a menu)
    this.lastSeq = null;
    this.clockOffset = 0; // the game's server clock minus this PC's clock, in ms
    this.actions = new Map();
    this.actionsBlocked = false;
    this.contract = null;
    this.contractRevision = null;
    this.deadSince = 0;
    this.healthWasZero = false;
    this.qt = { previous: null, etaSeen: false };
    this.client = null;
    this.metadata = null;
    this.running = false;
    this.generation = 0; // goes up when the settings change, so a dial in flight is dropped
    this.attempt = 0;
    this.fastUntil = 0;
    this.launchedAt = 0;
    this.gameRunning = null;
    this.lastTrigger = new Map();
    this.autoPassphrase = null;
    this.autoCheckedAt = 0;
    this.autoMisses = 0;
    this.lastAutoReason = '';
    this.rejected = null; // the passphrase the game refused last; not sent again
    this.runningCheck = { at: 0, value: null };
    this.noServerSince = 0; // when the port started answering without gRPC
    this.port = 2942; // the port dialled last, for the settings panel
    this.wake = null;
    this.stream = null;
    this.watchdog = null;
    this.looping = false;
  }

  get status() {
    return this.state;
  }

  // Dead from a death event or health at zero, until a respawn or health comes back, and
  // for at most 30 seconds.
  get dead() {
    return !!this.deadSince;
  }

  // The game's own clock, for countdowns. It falls back to this PC's clock.
  serverNow(now = Date.now()) {
    return now + this.clockOffset;
  }

  setStatus(state, detail = '') {
    if (this.state.state === state && this.state.detail === detail) return;
    this.state = { state, detail };
    log.info('telemetry:', state, detail);
    this.emit('status', this.state);
  }

  isLive() {
    return this.state.state === 'live' || this.state.state === 'stale';
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.watchdog = setInterval(() => this.checkStale(), 1000);
    if (!this.looping) this.run();
  }

  // The connection loop. A bug in it must not end the link for good: log it and start over.
  run() {
    this.looping = true;
    this.loop()
      .catch((err) => log.error('telemetry loop crashed', err))
      .finally(() => {
        this.looping = false;
        if (this.running) setTimeout(() => this.running && !this.looping && this.run(), 5000);
      });
  }

  stop() {
    this.running = false;
    clearInterval(this.watchdog);
    this.kick();
    this.closeSession();
  }

  // Retry now, for example after the player pressed Retry or the game started. A passphrase
  // the game refused gets one more try.
  kick() {
    this.attempt = 0;
    this.autoMisses = 0;
    this.rejected = null;
    this.runningCheck = { at: 0, value: this.runningCheck.value }; // look again soon
    if (this.wake) this.wake();
  }

  // Drop the current connection and start over, for example after the settings changed.
  restart() {
    this.generation += 1;
    this.noServerSince = 0; // the port may have changed
    this.closeSession();
    this.kick();
  }

  // Called with true or false when VSD Craft reports the game starting or exiting.
  setGameRunning(running) {
    const was = this.gameRunning;
    this.gameRunning = running;
    if (running && was !== true) {
      this.launchedAt = Date.now();
      this.fastUntil = this.launchedAt + LAUNCH_FAST_WINDOW_MS;
      this.autoPassphrase = null;
      passphrases.clearCache();
      this.kick();
    }
  }

  // Forget the cached passphrase, for example after the player regenerated it in the game.
  forgetPassphrase() {
    this.autoPassphrase = null;
    this.autoCheckedAt = 0;
    this.autoMisses = 0;
  }

  sleep(ms) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.wake = null;
        resolve();
      }, ms);
      this.wake = () => {
        clearTimeout(timer);
        this.wake = null;
        resolve();
      };
    });
  }

  backoff() {
    let delay = BACKOFF_MS[Math.min(this.attempt, BACKOFF_MS.length - 1)];
    this.attempt += 1;
    if (Date.now() < this.fastUntil) delay = Math.min(delay, LAUNCH_FAST_RETRY_MS);
    const jitter = 1 + (Math.random() * 0.4 - 0.2);
    return Math.round(delay * jitter);
  }

  // The passphrase typed in the settings wins; otherwise it is read from the game profile.
  // A miss is re-checked after 4 s, then less and less often, up to every 30 s.
  async passphrase(config) {
    const manual = (config.passphrase || '').trim();
    if (manual) return { passphrase: manual, source: 'settings' };
    const now = Date.now();
    if (this.autoPassphrase) return this.autoPassphrase;
    const wait = Math.min(30000, 4000 * 2 ** this.autoMisses);
    if (this.autoCheckedAt && now - this.autoCheckedAt < wait) return { reason: this.lastAutoReason || 'no-profile' };
    this.autoCheckedAt = now;
    const found = await passphrases.findPassphrase({ gameFolder: config.gameFolder });
    if (found.passphrase) {
      this.autoMisses = 0;
      this.autoPassphrase = { passphrase: found.passphrase, source: 'profile ' + found.channel };
      return this.autoPassphrase;
    }
    this.autoMisses += 1;
    this.lastAutoReason = found.reason;
    return { reason: found.reason };
  }

  // Whether the game runs: VSD Craft's launch notices when it sends them, else tasklist (cached 30 s).
  async gameIsRunning() {
    if (this.gameRunning !== null) return this.gameRunning;
    const now = Date.now();
    if (now - this.runningCheck.at < 30000) return this.runningCheck.value;
    const value = await passphrases.isGameRunning();
    // Seen starting since the last look: give it time to open its telemetry port.
    if (value && this.runningCheck.value === false) this.launchedAt = now;
    this.runningCheck = { at: now, value };
    return value;
  }

  async loop() {
    while (this.running) {
      const generation = this.generation;
      const config = this.getConfig();
      const host = config.host || '127.0.0.1';
      const port = Number(config.port) || 2942;
      this.port = port;

      const open = await tcpOpen(host, port);
      if (!this.running) break;
      if (generation !== this.generation) continue;
      if (!open) {
        this.noServerSince = 0;
        const running = await this.gameIsRunning();
        if (running && Date.now() - this.launchedAt < LAUNCH_GRACE_MS) this.setStatus('waiting', 'starting');
        else this.setStatus(running ? 'telemetry-off' : 'game-off');
        await this.sleep(Math.min(this.backoff(), 10000));
        continue;
      }

      const pass = await this.passphrase(config);
      if (!this.running) break;
      if (generation !== this.generation) continue;
      if (!pass.passphrase) {
        this.setStatus('no-passphrase', pass.reason || '');
        await this.sleep(5000);
        continue;
      }
      log.addSecret(pass.passphrase);

      if (pass.passphrase === this.rejected) {
        // The game refused this passphrase already, and sending it again only feeds the game's
        // throttle. Wait for a new one: the profile is read again every few seconds (the game
        // saves a regenerated passphrase there), a typed one waits for the settings to change.
        this.setStatus('bad-passphrase', pass.source);
        if (pass.source !== 'settings') this.forgetPassphrase();
        await this.sleep(pass.source === 'settings' ? 60000 : REJECTED_POLL_MS);
        continue;
      }

      // While retrying after a problem, keep showing it rather than flashing LINKING each time.
      if (this.state.state !== 'waiting' && this.state.state !== 'error') this.setStatus('connecting', pass.source);
      const started = Date.now();
      const outcome = await this.session(host, port, pass, generation);
      if (!this.running) break;
      if (outcome === 'restart' || outcome === 'failed') continue; // 'failed' has already waited
      if (outcome === 'live' && Date.now() - started >= 1000) this.attempt = 0;
      let delay = this.backoff();
      if (outcome === 'busy') delay = Math.max(delay, BUSY_WAIT_MS);
      if (outcome === 'rejected') delay = Math.max(delay, 1000);
      await this.sleep(delay);
    }
  }

  // One connection: probe with ListTriggerableActions, then stream until it ends. Resolves
  // 'live' (frames came), 'ended' (the stream ended before any frame), 'busy', 'rejected'
  // (the game refused the passphrase), 'failed' (the probe failed and the wait is done) or
  // 'restart' (the settings changed meanwhile).
  async session(host, port, pass, generation) {
    const client = new v1.GameTelemetryService(`${host}:${port}`, grpc.credentials.createInsecure(), {
      'grpc.max_receive_message_length': MAX_MESSAGE_BYTES,
      'grpc.enable_retries': 0,
    });
    const metadata = new grpc.Metadata();
    metadata.set('authorization', `Bearer ${pass.passphrase}`);
    const stale = () => generation !== this.generation || !this.running;

    try {
      const res = await unary(client, 'ListTriggerableActions', {}, metadata);
      if (stale()) {
        client.close();
        return 'restart';
      }
      this.actions = new Map(
        (res.actions || []).map((a) => [a.action_name, { category: a.category || '', holdable: !!a.holdable }]),
      );
      this.actionsBlocked = false;
      this.noServerSince = 0;
      log.info('telemetry: game lists', this.actions.size, 'actions');
    } catch (err) {
      client.close();
      if (stale()) return 'restart';
      await this.handleRpcError(err, pass);
      return 'failed';
    }

    this.client = client;
    this.metadata = metadata;
    this.resetSession();
    const result = await new Promise((resolve) => {
      let gotFrame = false;
      let done = false;
      const finish = (err) => {
        if (done) return;
        done = true;
        resolve({ gotFrame, err });
      };
      const stream = client.TelemetryStream({}, metadata);
      this.stream = stream;
      stream.on('data', (frame) => {
        gotFrame = true;
        this.onFrame(frame);
      });
      stream.on('error', (err) => finish(err));
      stream.on('end', () => finish(null));
    });
    this.closeSession();
    this.deadSince = 0;
    const code = result.err ? result.err.code : null;
    if (result.err && code !== grpc.status.CANCELLED) log.warn('telemetry: stream ended', codeName(code), result.err.details || '');
    if (stale()) return 'restart';
    if (code === grpc.status.UNAUTHENTICATED) {
      // Regenerate in the game closes streams this way; the old passphrase won't work again.
      this.rejectPassphrase(pass);
      return 'rejected';
    }
    if (this.isLive()) this.setStatus('connecting', 'reconnecting');
    if (code === grpc.status.RESOURCE_EXHAUSTED) return 'busy';
    if (result.gotFrame) return 'live';
    if (code === grpc.status.UNAVAILABLE) this.setStatus('waiting', result.err.details || '');
    return 'ended';
  }

  rejectPassphrase(pass) {
    this.rejected = pass.passphrase;
    this.forgetPassphrase();
    this.setStatus('bad-passphrase', pass.source);
  }

  async handleRpcError(err, pass) {
    const code = err && err.code;
    if (noGrpcServer(err)) {
      // Something answers on the port without speaking gRPC. Right after launch that can be the
      // game opening its service; if it lasts, another app has the port.
      const now = Date.now();
      if (!this.noServerSince) this.noServerSince = now;
      if (now - this.noServerSince >= NOT_GAME_AFTER_MS) {
        this.setStatus('error', 'not the game');
        await this.sleep(this.backoff());
      } else {
        this.setStatus('waiting', err.details.replace(/\s*\(\d{4}-[^)]*\)/g, '')); // drop grpc-js's time stamp
        await this.sleep(Math.min(this.backoff(), 5000)); // often enough to tell by about 30 s
      }
      return;
    }
    this.noServerSince = 0;
    if (code === grpc.status.UNAUTHENTICATED) {
      this.rejectPassphrase(pass);
      await this.sleep(1000);
    } else if (code === grpc.status.RESOURCE_EXHAUSTED) {
      this.setStatus('connecting', 'busy');
      await this.sleep(BUSY_WAIT_MS);
    } else if (code === grpc.status.UNAVAILABLE || code === grpc.status.DEADLINE_EXCEEDED) {
      // The port answers but the game isn't ready, or it has no passphrase yet.
      this.setStatus('waiting', (err && err.details) || '');
      await this.sleep(this.backoff());
    } else {
      log.warn('telemetry: probe failed', codeName(code), err && err.details);
      this.setStatus('error', code === grpc.status.UNIMPLEMENTED ? 'not the game' : codeName(code));
      await this.sleep(this.backoff());
    }
  }

  // A new connection is a new client: the game sends the contract details again, and the
  // frame numbers start over.
  resetSession() {
    const now = Date.now();
    this.lastSeq = null;
    this.freshAt = now;
    this.frameAt = now;
    this.contract = null;
    this.contractRevision = null;
    this.deadSince = 0;
    this.healthWasZero = false;
    this.qt = { previous: null, etaSeen: false };
  }

  closeSession() {
    if (this.stream) {
      try {
        this.stream.cancel();
      } catch {
        // already closed
      }
      this.stream = null;
    }
    if (this.client) {
      try {
        this.client.close();
      } catch {
        // already closed
      }
    }
    this.client = null;
    this.metadata = null;
  }

  onFrame(frame) {
    const now = Date.now();
    this.frameAt = now;
    this.frame = frame;

    // The game sends its last frame again while it builds no new one (a frozen game). The
    // header numbers each frame, so a number that holds still is a frozen stream.
    const header = frame.header || {};
    const seq = typeof header.sequence === 'number' ? header.sequence : null;
    const repeat = seq !== null && seq === this.lastSeq;
    if (!repeat) {
      this.lastSeq = seq;
      this.freshAt = now;
    }
    if (!inPlay(frame)) this.freshAt = now;

    if (!repeat) {
      // The game's clock is the server's. A gap of more than a day is a bad reading, not a clock.
      const offset = typeof header.game_time_unix_ms === 'number' && header.game_time_unix_ms > 0 ? header.game_time_unix_ms - now : NaN;
      if (Math.abs(offset) < 24 * 3600 * 1000) this.clockOffset = offset;
      this.absorbContract(frame);
      this.absorbLife(frame, now);
      this.absorbQuantum(frame);
    }

    if (this.state.state !== 'live' && now - this.freshAt <= STALE_AFTER_MS) this.setStatus('live');
    this.emit('frame', frame);
  }

  // The game sends a contract's details once per revision: keep the last ones received.
  absorbContract(frame) {
    const actor = frame.actor;
    if (!actor) return; // no player character right now (loading, menus): keep the last contract
    const tracked = actor.state && actor.state.tracked_contract;
    if (!tracked || !tracked.revision) {
      this.contract = null;
      this.contractRevision = null;
    } else if (tracked.details) {
      this.contract = tracked.details;
      this.contractRevision = tracked.revision;
    }
  }

  absorbLife(frame, now) {
    const events = (frame.events && frame.events.events) || [];
    for (const event of events) {
      const type = shortEnum(event.type, 'GAME_EVENT_TYPE_');
      if (type === 'ACTOR_DEAD') this.deadSince = now;
      else if (type === 'ACTOR_SPAWN' || type === 'ACTOR_RESPAWN') this.deadSince = 0;
      this.emit('event', type);
    }
    // Health reaching zero is a death too, and health coming back a revival.
    const health = frame.actor && frame.actor.vitals && frame.actor.vitals.health;
    if (health && typeof health.max === 'number' && health.max > 0) {
      const zero = !(typeof health.current === 'number' && health.current > 0);
      if (zero && !this.healthWasZero) this.deadSince = this.deadSince || now;
      else if (!zero && this.healthWasZero) this.deadSince = 0;
      this.healthWasZero = zero;
    }
  }

  // Whether the game has given an arrival time during this jump: when it goes away again,
  // the jump is over.
  absorbQuantum(frame) {
    const v = frame.vehicle && frame.vehicle.state;
    const q = v && v.quantum_travel;
    const state = q ? shortEnum(q.state, 'QUANTUM_TRAVEL_STATE_') : null;
    if (state === 'TRAVELING') {
      if (this.qt.previous !== 'TRAVELING') this.qt = { previous: 'TRAVELING', etaSeen: false };
      if (typeof q.eta_seconds === 'number') this.qt.etaSeen = true;
    } else {
      this.qt = { previous: state, etaSeen: false };
    }
  }

  checkStale() {
    const now = Date.now();
    if (this.deadSince && now - this.deadSince > DEAD_TIMEOUT_MS) this.deadSince = 0;
    if (!this.isLive()) return;
    const age = now - this.frameAt;
    if (age > DROP_AFTER_MS && this.stream) {
      log.warn('telemetry: no frames for', age, 'ms; reconnecting');
      this.closeSession();
      return;
    }
    const stale = age > STALE_AFTER_MS || now - this.freshAt > STALE_AFTER_MS;
    if (stale && this.state.state === 'live') this.setStatus('stale');
    else if (!stale && this.state.state === 'stale') this.setStatus('live');
  }

  // Sends one game action. Only ever called from a key press.
  async trigger(name, holdMs = 0) {
    if (!name) return { ok: false, reason: 'no-action' };
    if (!this.client || !this.isLive()) return { ok: false, reason: 'offline' };
    if (this.actions.size && !this.actions.has(name)) return { ok: false, reason: 'not-allowed' };
    const now = Date.now();
    if (now - (this.lastTrigger.get(name) || 0) < SAME_ACTION_GAP_MS) return { ok: false, reason: 'too-fast' };
    this.lastTrigger.set(name, now);

    const request = { action_name: name };
    const info = this.actions.get(name);
    if (holdMs > 0 && info && info.holdable) request.hold_ms = Math.min(10000, Math.round(holdMs));
    try {
      const res = await unary(this.client, 'TriggerGameAction', request, this.metadata);
      const status = shortEnum(res.status, 'TRIGGER_GAME_ACTION_STATUS_');
      if (status === 'OK') this.actionsBlocked = false;
      log.info('action', name, '->', status, res.message || '');
      return { ok: status === 'OK', status, message: res.message || '' };
    } catch (err) {
      const code = codeName(err.code);
      log.warn('action', name, 'failed', code, err.details || '');
      if (['PERMISSION_DENIED', 'FAILED_PRECONDITION', 'UNIMPLEMENTED'].includes(code)) {
        this.actionsBlocked = true;
        this.emit('status', this.state);
      }
      return { ok: false, reason: 'error', status: code, message: err.details || '' };
    }
  }
}

module.exports = { Telemetry, shortEnum, inPlay, tcpOpen, PROTO_OPTIONS, packageDefinition, v1, STALE_AFTER_MS };
