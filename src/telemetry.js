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
const STALE_AFTER_MS = 5000;
const DROP_AFTER_MS = 20000;
const MAX_MESSAGE_BYTES = 1024 * 1024;
const SAME_ACTION_GAP_MS = 220; // the game rate-limits the same action within 200 ms
const BACKOFF_MS = [1000, 2000, 4000, 8000, 16000, 30000];
const LAUNCH_FAST_RETRY_MS = 2000;
const LAUNCH_FAST_WINDOW_MS = 3 * 60 * 1000;

function shortEnum(value, prefix) {
  if (typeof value !== 'string') return 'UNSPECIFIED';
  return value.startsWith(prefix) ? value.slice(prefix.length) : value;
}

function tcpOpen(host, port, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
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

class Telemetry extends EventEmitter {
  // getConfig() returns { host, port, passphrase, gameFolder }; a blank passphrase means "find it".
  constructor({ getConfig }) {
    super();
    this.getConfig = getConfig;
    this.state = { state: 'starting', detail: '' };
    this.frame = null;
    this.frameAt = 0;
    this.actions = new Map();
    this.actionsBlocked = false;
    this.contract = null;
    this.contractRevision = null;
    this.dead = false;
    this.client = null;
    this.metadata = null;
    this.running = false;
    this.attempt = 0;
    this.fastUntil = 0;
    this.gameRunning = null;
    this.lastTrigger = new Map();
    this.autoPassphrase = null;
    this.autoCheckedAt = 0;
    this.autoMisses = 0;
    this.lastAutoReason = '';
    this.runningCheck = { at: 0, value: null };
    this.wake = null;
    this.stream = null;
    this.watchdog = null;
  }

  get status() {
    return this.state;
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
    this.loop().catch((err) => log.error('telemetry loop crashed', err));
  }

  stop() {
    this.running = false;
    clearInterval(this.watchdog);
    this.kick();
    this.closeSession();
  }

  // Retry now, for example after the player changed the settings or the game started.
  kick() {
    this.attempt = 0;
    this.autoMisses = 0;
    this.runningCheck = { at: 0, value: null };
    if (this.wake) this.wake();
  }

  // Drop the current connection and start over, for example after the settings changed.
  restart() {
    this.closeSession();
    this.kick();
  }

  // Called with true or false when VSD Craft reports the game starting or exiting.
  setGameRunning(running) {
    const was = this.gameRunning;
    this.gameRunning = running;
    if (running && was !== true) {
      this.fastUntil = Date.now() + LAUNCH_FAST_WINDOW_MS;
      this.autoPassphrase = null;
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
    this.runningCheck = { at: now, value };
    return value;
  }

  async loop() {
    while (this.running) {
      const config = this.getConfig();
      const host = config.host || '127.0.0.1';
      const port = Number(config.port) || 2942;

      const open = await tcpOpen(host, port);
      if (!this.running) break;
      if (!open) {
        const running = await this.gameIsRunning();
        this.setStatus(running ? 'telemetry-off' : 'game-off');
        await this.sleep(Math.min(this.backoff(), 10000));
        continue;
      }

      const pass = await this.passphrase(config);
      if (!pass.passphrase) {
        this.setStatus('no-passphrase', pass.reason || '');
        await this.sleep(5000);
        continue;
      }
      log.addSecret(pass.passphrase);

      this.setStatus('connecting', pass.source);
      const ok = await this.session(host, port, pass);
      if (!this.running) break;
      if (ok) {
        this.attempt = 0;
        await this.sleep(1000);
      }
    }
  }

  // One connection: probe with ListTriggerableActions, then stream until it ends.
  async session(host, port, pass) {
    const client = new v1.GameTelemetryService(`${host}:${port}`, grpc.credentials.createInsecure(), {
      'grpc.max_receive_message_length': MAX_MESSAGE_BYTES,
      'grpc.enable_retries': 0,
    });
    const metadata = new grpc.Metadata();
    metadata.set('authorization', `Bearer ${pass.passphrase}`);

    try {
      const res = await unary(client, 'ListTriggerableActions', {}, metadata);
      this.actions = new Map(
        (res.actions || []).map((a) => [a.action_name, { category: a.category || '', holdable: !!a.holdable }]),
      );
      this.actionsBlocked = false;
      log.info('telemetry: game lists', this.actions.size, 'actions');
    } catch (err) {
      client.close();
      await this.handleRpcError(err, pass);
      return false;
    }

    this.client = client;
    this.metadata = metadata;
    const live = await new Promise((resolve) => {
      let gotFrame = false;
      const stream = client.TelemetryStream({}, metadata);
      this.stream = stream;
      stream.on('data', (frame) => {
        gotFrame = true;
        this.onFrame(frame);
      });
      stream.on('error', (err) => {
        if (err.code !== grpc.status.CANCELLED) log.warn('telemetry: stream ended', codeName(err.code), err.details || '');
        if (err.code === grpc.status.UNAUTHENTICATED) {
          this.forgetPassphrase();
          this.setStatus('bad-passphrase', pass.source);
        }
        resolve(gotFrame);
      });
      stream.on('end', () => resolve(gotFrame));
    });
    this.closeSession();
    if (this.state.state === 'live' || this.state.state === 'stale') this.setStatus('connecting', 'reconnecting');
    return live;
  }

  async handleRpcError(err, pass) {
    const code = err && err.code;
    if (code === grpc.status.UNAUTHENTICATED) {
      this.forgetPassphrase();
      this.setStatus('bad-passphrase', pass.source);
      await this.sleep(pass.source === 'settings' ? 15000 : 8000);
    } else if (code === grpc.status.RESOURCE_EXHAUSTED) {
      this.setStatus('connecting', 'busy');
      await this.sleep(1500);
    } else if (code === grpc.status.UNAVAILABLE) {
      // The port answers but the game isn't ready, or it has no passphrase yet.
      this.setStatus('waiting', err.details || '');
      await this.sleep(this.backoff());
    } else {
      log.warn('telemetry: probe failed', codeName(code), err && err.details);
      this.setStatus('error', codeName(code));
      await this.sleep(this.backoff());
    }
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
    this.frame = frame;
    this.frameAt = Date.now();

    const tracked = frame.actor && frame.actor.state && frame.actor.state.tracked_contract;
    if (!frame.actor) {
      // No player yet (loading, menu): keep the last contract.
    } else if (!tracked) {
      this.contract = null;
      this.contractRevision = null;
    } else if (tracked.details) {
      this.contract = tracked.details;
      this.contractRevision = tracked.revision ?? 0;
    }

    const events = (frame.events && frame.events.events) || [];
    for (const event of events) {
      const type = shortEnum(event.type, 'GAME_EVENT_TYPE_');
      if (type === 'ACTOR_DEAD') this.dead = true;
      else if (type === 'ACTOR_SPAWN' || type === 'ACTOR_RESPAWN') this.dead = false;
      this.emit('event', type);
    }

    if (this.state.state !== 'live') this.setStatus('live');
    this.emit('frame', frame);
  }

  checkStale() {
    if (!this.isLive()) return;
    const age = Date.now() - this.frameAt;
    if (age > DROP_AFTER_MS && this.stream) {
      log.warn('telemetry: no frames for', age, 'ms; reconnecting');
      this.closeSession();
    } else if (age > STALE_AFTER_MS && this.state.state === 'live') {
      this.setStatus('stale');
    }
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

module.exports = { Telemetry, shortEnum, tcpOpen, PROTO_OPTIONS, packageDefinition, v1 };
