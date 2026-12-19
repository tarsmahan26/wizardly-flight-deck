'use strict';
// A stand-in for Star Citizen's telemetry service: the same gRPC service, the same
// passphrase rule (authorization: Bearer <passphrase>), frames about 20 times a second from
// the ship simulation, and game actions that change the simulation.

const grpc = require('@grpc/grpc-js');
const { v1 } = require('../../src/telemetry');
const { ShipSim, ACTIONS } = require('./sim');

const SAME_ACTION_MS = 200;

function startMockGame({ passphrase = 'wizard-test-pass', actionsEnabled = true, intervalMs = 50, sim = new ShipSim(), port = 0, listActions = ACTIONS } = {}) {
  const server = new grpc.Server();
  const streams = new Set();
  const calls = [];
  const lastAction = new Map();
  const game = {
    sim,
    calls,
    passphrase,
    actionsEnabled,
    port: 0,
    frozen: false,
    streamsOpened: 0,
    authFailures: 0,
  };

  const authorised = (call) => {
    const value = call.metadata.get('authorization')[0];
    const ok = value === `Bearer ${game.passphrase}`;
    if (!ok) game.authFailures += 1;
    return ok;
  };
  const denied = () => ({ code: grpc.status.UNAUTHENTICATED, details: 'missing or invalid passphrase' });

  server.addService(v1.GameTelemetryService.service, {
    ListTriggerableActions(call, callback) {
      if (!authorised(call)) return callback(denied());
      callback(null, { actions: listActions });
    },
    TriggerGameAction(call, callback) {
      if (!authorised(call)) return callback(denied());
      const name = call.request.action_name;
      calls.push({ name, hold_ms: call.request.hold_ms, at: Date.now() });
      if (!game.actionsEnabled) return callback({ code: grpc.status.PERMISSION_DENIED, details: 'trigger_actions_enabled=0' });
      if (!listActions.some((a) => a.action_name === name)) return callback(null, { status: 'TRIGGER_GAME_ACTION_STATUS_UNKNOWN_ACTION', message: '' });
      const now = Date.now();
      if (now - (lastAction.get(name) || 0) < SAME_ACTION_MS) return callback(null, { status: 'TRIGGER_GAME_ACTION_STATUS_RATE_LIMITED', message: '' });
      lastAction.set(name, now);
      const status = sim.apply(name);
      callback(null, { status: `TRIGGER_GAME_ACTION_STATUS_${status}`, message: '' });
    },
    TelemetryStream(call) {
      if (!authorised(call)) {
        call.emit('error', denied());
        return;
      }
      game.streamsOpened += 1;
      streams.add(call);
      let last = Date.now();
      const timer = setInterval(() => {
        const now = Date.now();
        sim.tick(now - last);
        last = now;
        if (game.frozen) return;
        call.write(sim.frame());
      }, intervalMs);
      const stop = () => {
        clearInterval(timer);
        streams.delete(call);
      };
      call.on('cancelled', stop);
      call.on('close', stop);
      call.on('finish', stop);
      call.on('error', stop);
    },
  });

  // The player clicks Regenerate: open streams close with UNAUTHENTICATED.
  game.regenerate = (next) => {
    game.passphrase = next;
    for (const call of [...streams]) call.emit('error', denied());
  };

  game.stop = () =>
    new Promise((resolve) => {
      for (const call of [...streams]) {
        try {
          call.end();
        } catch {
          // gone
        }
      }
      server.tryShutdown(() => resolve());
      setTimeout(() => {
        server.forceShutdown();
        resolve();
      }, 500);
    });

  return new Promise((resolve, reject) => {
    server.bindAsync(`127.0.0.1:${port}`, grpc.ServerCredentials.createInsecure(), (err, bound) => {
      if (err) return reject(err);
      game.port = bound;
      resolve(game);
    });
  });
}

module.exports = { startMockGame };
