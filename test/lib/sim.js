'use strict';
// A small ship simulation that answers like the game: it builds telemetry frames with the
// real field names (checked against the schema in the tests) and reacts to game actions the
// way the game does, gear taking a moment to move, master mode spooling, and so on.

const GEAR_MS = 1500;
const MODE_SPOOL_MS = 1200;
const QT_SPOOL_MS = 3000; // the drive spools up in NAV mode
const QT_CALIBRATE_MS = 2000; // then calibrates on a destination

const avail = (enabled, active = enabled) => ({ enabled, active });

class ShipSim {
  constructor(opts = {}) {
    this.t = 0;
    this.seq = 0;
    this.inGame = opts.inGame ?? true;
    this.inShip = opts.inShip ?? true;
    this.dead = false;
    this.events = [];
    this.ship = {
      name: 'RSI Perseus',
      class_name: 'RSI_Perseus',
      manufacturer: 'Roberts Space Industries',
      lights: false,
      doorsOpen: false,
      locked: true,
      gear: 'DEPLOYED',
      gearUntil: 0,
      landed: true,
      power: { powerplants: true, engines: true, weapons: true, coolers: true, life_support: true, gravity_generators: true, sensors: true, shield_generators: true, shield_emitters: true },
      shields: 1,
      faces: [1, 1, 1, 1],
      health: 1,
      h2: 0.86,
      qt: 0.92,
      boost: { engaged: false, output: 0, reserves: 1, critical: false },
      mode: 'SCM',
      modeSpoolUntil: 0,
      quantum: { state: 'IDLE', spool: 0, calibration: 0, eta: undefined, distance: undefined, dest: '' },
      speed: 0,
      altitude: 2250,
      radarAltitude: 0,
      vsi: 0,
      heading: 92,
      g: 1,
      gMax: 1.4,
      atmo: 1.12,
      ifcs: {
        ifcs_coupled: avail(true),
        ifcs_esp: avail(true),
        ifcs_gravity_compensation: avail(true),
        ifcs_g_safe: avail(true),
        ifcs_cruise_mode: avail(false),
        ifcs_speed_limiter: avail(true),
        ifcs_proximity_assist: avail(true),
        ifcs_stability: avail(true),
        ifcs_core: avail(true),
        ifcs_wind_compensation: avail(true),
        ifcs_command_behaviour: avail(false),
      },
      nightVision: false,
      annunciators: { pwr: 'NOMINAL', wpn: 'NOMINAL', thr: 'NOMINAL', shld: 'NOMINAL', cool: 'NOMINAL', qdrv: 'NOMINAL', radr: 'NOMINAL', prox: 'NOMINAL', hit: 'OFF', misl: 'OFF' },
      gimbalsLocked: false,
      staggered: false,
      precisionLines: true,
    };
    this.player = {
      name: 'WizardlyGaming',
      uec: 5800000,
      crime: 0,
      health: 100,
      oxygen: 100,
      hierarchy: [['stanton', 'Stanton'], ['hurston', 'Hurston'], ['lorville', 'Lorville']],
      jurisdiction: 'Hurston Dynamics',
      armistice: true,
      contract: { revision: 1, title: 'Escort Fuel Tank', objectives_completed: 1, objectives_total: 3, endsInMs: 25 * 60 * 1000, objective: 'Meet the tanker at the station' },
      contractSentRevision: null,
    };
    this.debug = { fps: 62.4, ping: 41, serverFps: 29.5, shard: 'USE1C-042' };
    // The header carries the server's real clock (UTC); the debug section the in-universe date.
    this.clockSkewMs = opts.clockSkewMs ?? 0; // the server clock minus this PC's clock
    this.universeTime = Date.UTC(2956, 11, 18, 22, 0, 0);
  }

  serverTime() {
    return Date.now() + this.clockSkewMs;
  }

  // Moves time forward: gear finishes moving, master mode finishes spooling.
  tick(ms) {
    this.t += ms;
    this.universeTime += ms;
    const s = this.ship;
    if (s.gearUntil && this.t >= s.gearUntil) {
      s.gear = s.gear === 'DEPLOYING' ? 'DEPLOYED' : 'RETRACTED';
      s.gearUntil = 0;
    }
    if (s.modeSpoolUntil && this.t >= s.modeSpoolUntil) s.modeSpoolUntil = 0;
    // The drive spools only in NAV mode, and calibrates once spooled with a destination set.
    const q = s.quantum;
    if (q.state === 'IDLE' && !q.hold) {
      if (s.mode === 'NAVIGATION' && !s.modeSpoolUntil) {
        q.spool = Math.min(1, q.spool + ms / QT_SPOOL_MS);
        if (q.spool >= 1 && q.dest) q.calibration = Math.min(1, q.calibration + ms / QT_CALIBRATE_MS);
        if (!q.dest) q.calibration = 0;
      } else {
        q.spool = 0;
        q.calibration = 0;
      }
    }
  }

  // Applies a game action; returns the game's status word.
  apply(name) {
    const s = this.ship;
    if (!this.inGame) return 'FILTERED';
    const flip = (key) => {
      s.ifcs[key] = avail(!s.ifcs[key].enabled);
      return 'OK';
    };
    switch (name) {
      case 'v_toggle_landing_system':
        if (s.gear === 'DEPLOYED' || s.gear === 'RETRACTING') s.gear = 'RETRACTING';
        else s.gear = 'DEPLOYING';
        s.gearUntil = this.t + GEAR_MS;
        return 'OK';
      case 'v_lights':
        s.lights = !s.lights;
        return 'OK';
      case 'v_toggle_all_doors':
        s.doorsOpen = !s.doorsOpen;
        return 'OK';
      case 'v_toggle_all_doorlocks':
        s.locked = !s.locked;
        return 'OK';
      case 'v_power_toggle': {
        const on = !Object.values(s.power).every(Boolean);
        for (const k of Object.keys(s.power)) s.power[k] = on;
        return 'OK';
      }
      case 'v_power_toggle_thrusters':
        s.power.engines = !s.power.engines;
        return 'OK';
      case 'v_power_toggle_shields':
        s.power.shield_generators = !s.power.shield_generators;
        return 'OK';
      case 'v_power_toggle_weapons':
        s.power.weapons = !s.power.weapons;
        return 'OK';
      case 'v_ifcs_vector_decoupling_toggle':
        return flip('ifcs_coupled');
      case 'v_ifcs_toggle_esp':
        return flip('ifcs_esp');
      case 'v_ifcs_toggle_gforce_safety':
        return flip('ifcs_g_safe');
      case 'v_ifcs_throttle_swap_mode':
        return flip('ifcs_cruise_mode');
      case 'v_ifcs_speed_limiter_toggle':
        return flip('ifcs_speed_limiter');
      case 'v_ifcs_proximity_assist_toggle':
        return flip('ifcs_proximity_assist');
      case 'v_light_amplification_toggle':
        s.nightVision = !s.nightVision;
        return 'OK';
      case 'v_weapon_gimbals_state_toggle':
        s.gimbalsLocked = !s.gimbalsLocked;
        return 'OK';
      case 'v_master_mode_cycle':
        s.mode = s.mode === 'SCM' ? 'NAVIGATION' : 'SCM';
        s.modeSpoolUntil = this.t + MODE_SPOOL_MS;
        return 'OK';
      case 'v_master_mode_set_nav':
        if (s.mode !== 'NAVIGATION') {
          s.mode = 'NAVIGATION';
          s.modeSpoolUntil = this.t + MODE_SPOOL_MS;
        }
        return 'OK';
      case 'v_master_mode_set_scm':
        if (s.mode !== 'SCM') {
          s.mode = 'SCM';
          s.modeSpoolUntil = this.t + MODE_SPOOL_MS;
        }
        return 'OK';
      case 'v_toggle_qdrive_engagement':
        s.quantum.state = s.quantum.state === 'OFF' ? 'IDLE' : 'OFF';
        if (s.quantum.state === 'OFF') Object.assign(s.quantum, { spool: 0, calibration: 0 });
        return 'OK';
      case 'v_flightready':
      case 'v_atc_request':
      case 'v_invoke_ping':
      case 'v_self_destruct':
      case 'v_toggle_docking_request':
      case 'v_starmap':
        return 'OK';
      default:
        return 'UNKNOWN_ACTION';
    }
  }

  die() {
    this.dead = true;
    this.events.push('GAME_EVENT_TYPE_ACTOR_DEAD');
  }

  respawn() {
    this.dead = false;
    this.events.push('GAME_EVENT_TYPE_ACTOR_RESPAWN');
  }

  vehicleState() {
    const s = this.ship;
    const q = s.quantum;
    const quantum_travel = { state: `QUANTUM_TRAVEL_STATE_${q.state}`, spool_ratio: q.spool, calibration_ratio: q.calibration };
    if (q.dest) quantum_travel.destination = { id: q.dest.toLowerCase().replace(/\W+/g, '_'), display_name: q.dest };
    if (q.eta !== undefined) quantum_travel.eta_seconds = q.eta;
    if (q.distance !== undefined) quantum_travel.remaining_distance_m = q.distance;
    return {
      name: s.name,
      class_name: s.class_name,
      manufacturer: s.manufacturer,
      type: 'VEHICLE_TYPE_SPACESHIP',
      lights_enabled: s.lights,
      doors: {
        open_state: s.doorsOpen ? 'DOOR_OPEN_STATE_OPENED' : 'DOOR_OPEN_STATE_CLOSED',
        lock_state: s.locked ? 'DOOR_LOCK_STATE_LOCKED' : 'DOOR_LOCK_STATE_UNLOCKED',
      },
      annunciators: Object.fromEntries(Object.entries(s.annunciators).map(([k, v]) => [k, `ANNUNCIATOR_STATE_${v}`])),
      flight: {
        state: { is_landed: s.landed, gear: `VEHICLE_COMPONENT_DEPLOYMENT_STATE_${s.gear}` },
        settings: { ...s.ifcs, flight_light_amplification: s.nightVision, ifcs_spacebreak_enables_boost: true, course_prediction: true },
        instruments: {
          speed: s.speed,
          hydrogen_fuel: s.h2,
          quantum_fuel: s.qt,
          g_meter: { current: s.g, max: s.gMax },
          boost: { ...s.boost },
          altitude: s.altitude,
          radar_altitude: s.radarAltitude,
          vertical_speed_indicator: s.vsi,
          atmospheric_density: s.atmo,
          heading: s.heading,
        },
      },
      power: { ...s.power },
      shields: s.shields === null ? undefined : { level: s.shields, faces: [...s.faces] }, // null: no shields
      health: s.health,
      master_mode: { mode: `VEHICLE_MASTER_MODE_${s.mode}`, spooled: !s.modeSpoolUntil },
      quantum_travel,
    };
  }

  frame() {
    this.seq += 1;
    const frame = {
      header: { sequence: this.seq, game_time_unix_ms: this.serverTime() },
      game: {
        state: this.inGame ? 'GAME_STATE_IN_GAME' : 'GAME_STATE_FRONT_END',
        menu_open: false,
        game_mode: 'pu',
        debug: {
          fps: this.debug.fps,
          frame_time_ms: 16,
          main_thread_ms: 9,
          render_thread_ms: 7,
          universe_time_unix_ms: this.universeTime,
          network: { ping_ms: this.debug.ping, packet_loss_percent: 0, bits_per_second_in: 800000, bits_per_second_out: 120000 },
          server: { fps: this.debug.serverFps, min_frame_time_ms: 30, max_frame_time_ms: 40, hitch_count: 0 },
          shard_id: 'use1c-042',
          shard_name: this.debug.shard,
        },
      },
    };
    if (!this.inGame) return frame;

    const p = this.player;
    const contract = { revision: p.contract.revision };
    if (p.contractSentRevision !== p.contract.revision) {
      contract.details = {
        contract_id: 'c-001',
        title: p.contract.title,
        giver_name: 'Foxwell Enforcement',
        current_objective: { text: p.contract.objective },
        objectives_completed: p.contract.objectives_completed,
        objectives_total: p.contract.objectives_total,
        ends_at_unix_ms: p.contract.endsAt || (p.contract.endsAt = this.serverTime() + p.contract.endsInMs),
      };
      p.contractSentRevision = p.contract.revision;
    }
    frame.actor = {
      vitals: {
        health: { current: p.health, max: 100 },
        oxygen: { current: p.oxygen, max: 100 },
        hunger: { current: 80, max: 100 },
        thirst: { current: 70, max: 100 },
        body_temperature: { current: 36.8, max: 45 },
        heart_rate: 72,
        gravity: 1,
        pressure: 1,
        intoxication_level: 0,
      },
      state: {
        locomotion: this.inShip ? 'ACTOR_LOCOMOTION_STATE_SEATED' : 'ACTOR_LOCOMOTION_STATE_ON_FOOT',
        crew_role: 'ACTOR_CREW_ROLE_PILOT',
        seat_name: this.inShip ? 'Pilot seat' : '',
        uec_balance: p.uec,
        location: {
          hierarchy: p.hierarchy.map(([id, display_name]) => ({ id, display_name })),
          jurisdiction: { id: 'hurston_dynamics', display_name: p.jurisdiction },
          armistice_zone: p.armistice,
        },
        tracked_contract: contract,
        crime_stat: p.crime,
        player_name: p.name,
      },
      environment: { external_temperature: 21, ambient_radiation_rate: 0.01, breathable_atmosphere: true },
    };
    if (this.inShip) {
      frame.actor.state.operator_mode = 'ACTOR_OPERATOR_MODE_FLIGHT';
      frame.vehicle = { state: this.vehicleState() };
      frame.weapons = {
        settings: { gimbals_locked: this.ship.gimbalsLocked, staggered_fire: this.ship.staggered, precision_lines: this.ship.precisionLines, magnified_ui: false },
        preset_index: 0,
        preset_name: 'All guns',
        weapons: [
          { name: 'CF-447 Rhino Repeater', is_powered: true, ready_to_fire: true, contained_in_preset: true },
          { name: 'CF-447 Rhino Repeater', is_powered: true, ready_to_fire: true, contained_in_preset: true },
          { name: 'Size 7 Ballistic Cannon', is_powered: true, ready_to_fire: false, contained_in_preset: false },
        ],
        countermeasures: [
          { type: 'COUNTERMEASURE_TYPE_DECOY', amount: 24 },
          { type: 'COUNTERMEASURE_TYPE_NOISE', amount: 8 },
        ],
      };
    }
    if (this.events.length) {
      frame.events = { events: this.events.map((type) => ({ type })) };
      this.events = [];
    }
    return frame;
  }
}

// The actions the game lists (a short, realistic subset) and which can be held.
const ACTIONS = [
  ['v_flightready', 'spaceship_general', false],
  ['v_self_destruct', 'spaceship_general', false],
  ['v_toggle_landing_system', 'spaceship_movement', false],
  ['v_atc_request', 'spaceship_movement', false],
  ['v_master_mode_cycle', 'spaceship_movement', false],
  ['v_master_mode_set_nav', 'spaceship_movement', false],
  ['v_master_mode_set_scm', 'spaceship_movement', false],
  ['v_ifcs_vector_decoupling_toggle', 'spaceship_movement', false],
  ['v_ifcs_toggle_esp', 'spaceship_movement', false],
  ['v_ifcs_toggle_gforce_safety', 'spaceship_movement', false],
  ['v_ifcs_throttle_swap_mode', 'spaceship_movement', false],
  ['v_ifcs_speed_limiter_toggle', 'spaceship_movement', false],
  ['v_ifcs_proximity_assist_toggle', 'spaceship_movement', false],
  ['v_toggle_qdrive_engagement', 'spaceship_quantum', false],
  ['v_toggle_docking_request', 'spaceship_docking', false],
  ['v_power_toggle', 'spaceship_power', false],
  ['v_power_toggle_shields', 'spaceship_power', false],
  ['v_power_toggle_thrusters', 'spaceship_power', false],
  ['v_power_toggle_weapons', 'spaceship_power', false],
  ['v_invoke_ping', 'spaceship_radar', true],
  ['v_lights', 'lights_controller', false],
  ['v_toggle_all_doors', 'seat_general', false],
  ['v_toggle_all_doorlocks', 'seat_general', false],
  ['v_light_amplification_toggle', 'seat_general', false],
  ['v_weapon_gimbals_state_toggle', 'spaceship_weapons', false],
  ['v_starmap', 'player', false],
].map(([action_name, category, holdable]) => ({ action_name, category, holdable }));

module.exports = { ShipSim, ACTIONS, GEAR_MS, MODE_SPOOL_MS, QT_SPOOL_MS, QT_CALIBRATE_MS };
