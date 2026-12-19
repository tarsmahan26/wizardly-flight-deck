'use strict';
// Every telemetry value a key can show or mirror, read from one frame.
// Frames are decoded with proto3 defaults left out: a scalar inside a message that is present
// reads as undefined when it is zero, so getters put the zero back. A message or an `optional`
// field that is absent stays undefined, which means "not set".

const f = require('./format');

const vehicle = (fr) => fr && fr.vehicle && fr.vehicle.state;
const flight = (fr) => vehicle(fr) && vehicle(fr).flight;
const inst = (fr) => flight(fr) && flight(fr).instruments;
const settings = (fr) => flight(fr) && flight(fr).settings;
const fstate = (fr) => flight(fr) && flight(fr).state;
const power = (fr) => vehicle(fr) && vehicle(fr).power;
const actor = (fr) => fr && fr.actor;
const astate = (fr) => actor(fr) && actor(fr).state;
const vitals = (fr) => actor(fr) && actor(fr).vitals;
const env = (fr) => actor(fr) && actor(fr).environment;
const weapons = (fr) => fr && fr.weapons;
const debug = (fr) => fr && fr.game && fr.game.debug;

// Reads `key` from `obj`, with proto3's dropped zero put back when obj exists.
const num = (obj, key) => (obj ? (typeof obj[key] === 'number' ? obj[key] : 0) : undefined);
const bool = (obj, key) => (obj ? !!obj[key] : undefined);
const str = (obj, key) => (obj ? obj[key] || '' : undefined);
const opt = (obj, key) => (obj ? obj[key] : undefined);

const stripEnum = (prefix) => (value) => {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') return 'UNKNOWN'; // a number: a state newer than this plugin
  return value.startsWith(prefix) ? value.slice(prefix.length) : value;
};
// An enum inside a present message: absent means the zero member.
const enumIn = (obj, key, prefix) => (obj ? stripEnum(prefix)(obj[key] ?? prefix + 'UNSPECIFIED') : undefined);

const ratio = (gauge) => (gauge && num(gauge, 'max') > 0 ? num(gauge, 'current') / gauge.max : undefined);

// --- Readouts: one value with a short label ------------------------------------------------

const SPACE_ALT = 1e6;

// Whole numbers up to 99999, then 1.25M: quantum travel runs to hundreds of millions.
const speedText = (v) => (Math.abs(v) < 1e5 ? f.fixed(v, 0) : f.compact(v, 2));

const READOUTS = [
  // Flight
  // The game sends m/s; the cockpit HUD reads km/h, so that is the default.
  { id: 'speed', group: 'Flight', label: 'SPEED', long: 'Speed (km/h, like the HUD)', unit: 'km/h', get: (fr) => num(inst(fr), 'speed'), text: (v) => speedText(v * 3.6) },
  { id: 'speed_ms', group: 'Flight', label: 'SPEED', long: 'Speed (m/s)', unit: 'm/s', get: (fr) => num(inst(fr), 'speed'), text: (v) => speedText(v) },
  {
    id: 'alt', group: 'Flight', label: 'ALT', long: 'Altitude (sea level)', unit: 'm',
    // Only set near a planet: unset reads SPACE.
    get: (fr) => { const i = inst(fr); if (!i) return undefined; return typeof i.altitude === 'number' ? i.altitude : Infinity; },
    text: (v) => (!f.finite(v) || Math.abs(v) >= SPACE_ALT ? 'SPACE' : Math.abs(v) >= 10000 ? `${f.fixed(v / 1000, 1)}k` : f.fixed(v, 0)),
  },
  {
    id: 'radar_alt', group: 'Flight', label: 'RADAR ALT', long: 'Radar altitude (above ground)', unit: 'm',
    get: (fr) => num(inst(fr), 'radar_altitude'),
    text: (v) => (!f.finite(v) || Math.abs(v) >= SPACE_ALT ? f.DASH : Math.abs(v) >= 10000 ? `${f.fixed(v / 1000, 1)}k` : f.fixed(v, 0)),
  },
  { id: 'vsi', group: 'Flight', label: 'V/SPEED', long: 'Vertical speed', unit: 'm/s', get: (fr) => num(inst(fr), 'vertical_speed_indicator'), text: (v) => (!f.finite(v) ? f.DASH : Math.abs(v) < 0.05 ? '0.0' : (v > 0 ? '+' : '') + f.fixed(v, 1)) },
  { id: 'heading', group: 'Flight', label: 'HEADING', long: 'Heading', unit: '\u00b0', get: (fr) => num(inst(fr), 'heading'), text: (v) => (f.finite(v) ? String(Math.round(((v % 360) + 360) % 360) % 360).padStart(3, '0') : f.DASH) },
  { id: 'g_load', group: 'Flight', label: 'G-LOAD', long: 'G-force', unit: 'G', get: (fr) => { const g = opt(inst(fr), 'g_meter'); return g ? num(g, 'current') : undefined; }, text: (v) => f.fixed(v, 1) },
  { id: 'g_max', group: 'Flight', label: 'PEAK G', long: 'Peak G-force', unit: 'G', get: (fr) => { const g = opt(inst(fr), 'g_meter'); return g ? num(g, 'max') : undefined; }, text: (v) => f.fixed(v, 1) },
  { id: 'atmo', group: 'Flight', label: 'ATMO', long: 'Atmospheric density', unit: 'kg/m\u00b3', get: (fr) => num(inst(fr), 'atmospheric_density'), text: (v) => f.fixed(v, 3) },
  { id: 'landed', group: 'Flight', label: 'LANDED', long: 'Landed or flying', get: (fr) => bool(fstate(fr), 'is_landed'), text: (v) => (v ? 'LANDED' : 'FLYING') },

  // Ship
  { id: 'ship', group: 'Ship', label: 'SHIP', long: 'Ship name', get: (fr) => str(vehicle(fr), 'name'), text: (v) => v || f.DASH, isText: true },
  { id: 'shields', group: 'Ship', label: 'SHIELDS', long: 'Shield level', unit: '%', none: 'NO SHIELDS', get: (fr) => { const s = opt(vehicle(fr), 'shields'); return s ? num(s, 'level') : undefined; }, text: f.percent },
  { id: 'hull', group: 'Ship', label: 'HULL', long: 'Hull health', unit: '%', get: (fr) => opt(vehicle(fr), 'health'), text: f.percent },
  { id: 'h2_fuel', group: 'Ship', label: 'FUEL', long: 'Hydrogen fuel', unit: '%', get: (fr) => num(inst(fr), 'hydrogen_fuel'), text: f.percent },
  { id: 'qt_fuel', group: 'Ship', label: 'QT FUEL', long: 'Quantum fuel', unit: '%', none: 'NO QT TANK', get: (fr) => opt(inst(fr), 'quantum_fuel'), text: f.percent },
  { id: 'decoys', group: 'Ship', label: 'FLARES', long: 'Decoy (flare) charges', none: 'NO WEAPONS', get: (fr) => countermeasure(fr, 'DECOY'), text: (v) => f.fixed(v, 0) },
  { id: 'noise', group: 'Ship', label: 'CHAFF', long: 'Noise (chaff) charges', none: 'NO WEAPONS', get: (fr) => countermeasure(fr, 'NOISE'), text: (v) => f.fixed(v, 0) },
  { id: 'weapons_ready', group: 'Ship', label: 'GUNS RDY', long: 'Weapons ready to fire', none: 'NO WEAPONS', get: (fr) => weaponCount(fr, true), text: (v) => v },
  { id: 'preset', group: 'Ship', label: 'PRESET', long: 'Active weapon group', none: 'NO WEAPONS', get: (fr) => str(weapons(fr), 'preset_name'), text: (v) => v || f.DASH, isText: true },

  // Pilot
  // A balance of exactly 0 means the game hasn't sent it yet, not an empty wallet.
  { id: 'uec', group: 'Pilot', label: 'aUEC', long: 'aUEC balance', get: (fr) => num(astate(fr), 'uec_balance'), text: (v) => (v ? f.compact(v, 2) : f.DASH) },
  { id: 'crimestat', group: 'Pilot', label: 'CRIMESTAT', long: 'CrimeStat', get: (fr) => num(astate(fr), 'crime_stat'), text: (v) => f.fixed(v, 0) },
  { id: 'health', group: 'Pilot', label: 'HEALTH', long: 'Health', unit: '%', get: (fr) => ratio(opt(vitals(fr), 'health')), text: f.percent },
  { id: 'oxygen', group: 'Pilot', label: 'OXYGEN', long: 'Blood oxygen', unit: '%', get: (fr) => ratio(opt(vitals(fr), 'oxygen')), text: f.percent },
  { id: 'body_temp', group: 'Pilot', label: 'BODY TEMP', long: 'Body temperature', unit: '\u00b0C', get: (fr) => { const g = opt(vitals(fr), 'body_temperature'); return g ? num(g, 'current') : undefined; }, text: (v) => f.fixed(v, 1) },
  { id: 'ext_temp', group: 'Pilot', label: 'OUTSIDE', long: 'Outside temperature', unit: '\u00b0C', get: (fr) => num(env(fr), 'external_temperature'), text: (v) => f.fixed(v, 0) },
  { id: 'radiation', group: 'Pilot', label: 'RADIATION', long: 'Radiation', get: (fr) => num(env(fr), 'ambient_radiation_rate'), text: (v) => f.fixed(v, 3) },
  { id: 'location', group: 'Pilot', label: 'LOCATION', long: 'Location', get: (fr) => locationName(fr, 'local'), text: (v) => v || f.DASH, isText: true },
  { id: 'system', group: 'Pilot', label: 'SYSTEM', long: 'Star system', get: (fr) => locationName(fr, 'system'), text: (v) => v || f.DASH, isText: true },
  { id: 'jurisdiction', group: 'Pilot', label: 'LAW', long: 'Jurisdiction', get: (fr) => { const l = opt(astate(fr), 'location'); if (!l) return undefined; return (l.jurisdiction && l.jurisdiction.display_name) || ''; }, text: (v) => v || 'NONE', isText: true },
  { id: 'armistice', group: 'Pilot', label: 'ZONE', long: 'Armistice zone', get: (fr) => { const l = opt(astate(fr), 'location'); return l ? !!l.armistice_zone : undefined; }, text: (v) => (v ? 'ARMISTICE' : 'OPEN'), isText: true },
  { id: 'pilot', group: 'Pilot', label: 'PILOT', long: 'Player name', get: (fr) => str(astate(fr), 'player_name'), text: (v) => v || f.DASH, isText: true },

  // Mission (the tracked contract)
  { id: 'mission', group: 'Mission', label: 'MISSION', long: 'Mission objectives done', needs: 'contract', text: (v) => v },
  { id: 'mission_time', group: 'Mission', label: 'TIME LEFT', long: 'Mission time left', needs: 'contract', text: (v) => v },

  // Game (frame rate and ping need Game Telemetry Debug Info = Yes)
  { id: 'fps', group: 'Game', label: 'FPS', long: 'Frame rate (needs Debug Info)', get: (fr) => { const d = debug(fr); return d ? num(d, 'fps') : undefined; }, text: (v) => f.fixed(v, 0), needsDebug: true },
  { id: 'ping', group: 'Game', label: 'PING', long: 'Ping (needs Debug Info)', unit: 'ms', get: (fr) => { const d = debug(fr); const n = d && d.network; return n ? num(n, 'ping_ms') : undefined; }, text: (v) => f.fixed(v, 0), needsDebug: true },
  { id: 'server_fps', group: 'Game', label: 'SERVER FPS', long: 'Server frame rate (needs Debug Info)', get: (fr) => { const d = debug(fr); const s = d && d.server; return s ? num(s, 'fps') : undefined; }, text: (v) => f.fixed(v, 0), needsDebug: true },
  { id: 'shard', group: 'Game', label: 'SHARD', long: 'Server shard (needs Debug Info)', get: (fr) => { const d = debug(fr); return d ? d.shard_name || d.shard_id || '' : undefined; }, text: (v) => v || f.DASH, isText: true, needsDebug: true },
];

function countermeasure(fr, type) {
  const w = weapons(fr);
  if (!w) return undefined;
  const list = w.countermeasures || [];
  const hit = list.find((c) => stripEnum('COUNTERMEASURE_TYPE_')(c.type) === type);
  return hit ? num(hit, 'amount') : 0;
}

function weaponCount(fr) {
  const w = weapons(fr);
  if (!w) return undefined;
  const list = w.weapons || [];
  return `${list.filter((x) => x.ready_to_fire).length}/${list.length}`;
}

function locationName(fr, which) {
  const l = opt(astate(fr), 'location');
  if (!l) return undefined;
  const h = l.hierarchy || [];
  if (!h.length) return '';
  const item = which === 'system' ? h[0] : h[h.length - 1];
  return (item && item.display_name) || '';
}

// --- Ship status: a level with warning colours ------------------------------------------

const STATUS = {
  shields: { label: 'SHIELDS', long: 'Shields', none: 'NO SHIELDS', get: (fr) => { const s = opt(vehicle(fr), 'shields'); return s ? num(s, 'level') : undefined; }, warn: 0.5, danger: 0.25 },
  hull: { label: 'HULL', long: 'Hull', none: 'NO DATA', get: (fr) => opt(vehicle(fr), 'health'), warn: 0.6, danger: 0.3 },
  h2_fuel: { label: 'FUEL', long: 'Hydrogen fuel', none: 'NO DATA', get: (fr) => num(inst(fr), 'hydrogen_fuel'), warn: 0.5, danger: 0.2 },
  qt_fuel: { label: 'QT FUEL', long: 'Quantum fuel', none: 'NO QT TANK', get: (fr) => opt(inst(fr), 'quantum_fuel'), warn: 0.5, danger: 0.2 },
};

// Shield faces in the order the game sends them: front, back, left, right.
function shieldFaces(fr) {
  const s = opt(vehicle(fr), 'shields');
  if (!s) return undefined;
  return (s.faces || []).map((x) => (typeof x === 'number' ? x : 0));
}

// --- Toggles: a state the game mirrors, and the action that flips it ---------------------

const deployment = (v) => stripEnum('VEHICLE_COMPONENT_DEPLOYMENT_STATE_')(v);
function deployState(value) {
  switch (deployment(value)) {
    case 'DEPLOYED': return 'on';
    case 'RETRACTED': return 'off';
    case 'DEPLOYING': return 'deploying';
    case 'RETRACTING': return 'retracting';
    default: return 'unknown';
  }
}
// A flight setting: `enabled` is the pilot's switch and `active` whether it is in effect right
// now (StarDeck reads them the same way). Only a missing section is unknown.
const availability = (obj, key) => {
  if (!obj) return 'unknown';
  const a = obj[key];
  if (!a) return 'unknown';
  return a.enabled ? 'on' : 'off';
};
const onOff = (v) => (v === undefined ? 'unknown' : v ? 'on' : 'off');
// Whether a setting that is switched on is also in effect right now (G-Safe pauses while
// boosting, every assist pauses when IFCS core is off). undefined when the game didn't say.
const inEffect = (key) => (fr) => {
  const s = settings(fr);
  const a = s && s[key];
  return a ? !!a.active : undefined;
};

const ALL_POWER = ['powerplants', 'engines', 'weapons', 'coolers', 'life_support', 'gravity_generators', 'sensors', 'shield_generators', 'shield_emitters'];

const TOGGLES = [
  { id: 'gear', group: 'Flight', label: 'GEAR', long: 'Landing gear', action: 'v_toggle_landing_system', on: 'DOWN', off: 'UP', state: (fr) => { const s = fstate(fr); if (!s) return 'unknown'; return s.gear === undefined ? 'unknown' : deployState(s.gear); } },
  { id: 'vtol', group: 'Flight', label: 'VTOL', long: 'VTOL', action: 'v_vtol_toggle', state: (fr) => { const s = fstate(fr); if (!s || s.vtol === undefined) return 'unknown'; return deployState(s.vtol); } },
  { id: 'lights', group: 'Ship', label: 'LIGHTS', long: 'Exterior lights', action: 'v_lights', state: (fr) => onOff(bool(vehicle(fr), 'lights_enabled')) },
  { id: 'doors', group: 'Ship', label: 'DOORS', long: 'Doors', action: 'v_toggle_all_doors', on: 'OPEN', off: 'CLOSED', state: (fr) => { const v = vehicle(fr); if (!v) return 'unknown'; if (!v.doors) return 'unknown'; const s = stripEnum('DOOR_OPEN_STATE_')(v.doors.open_state ?? 'DOOR_OPEN_STATE_UNSPECIFIED'); return s === 'OPENED' ? 'on' : s === 'CLOSED' ? 'off' : 'unknown'; } },
  { id: 'door_locks', group: 'Ship', label: 'LOCKS', long: 'Door locks', action: 'v_toggle_all_doorlocks', on: 'LOCKED', off: 'UNLOCKED', state: (fr) => { const v = vehicle(fr); if (!v || !v.doors) return 'unknown'; const s = stripEnum('DOOR_LOCK_STATE_')(v.doors.lock_state ?? 'DOOR_LOCK_STATE_UNSPECIFIED'); return s === 'LOCKED' ? 'on' : s === 'UNLOCKED' ? 'off' : 'unknown'; } },
  { id: 'power_all', group: 'Power', label: 'POWER', long: 'Ship power (all systems)', action: 'v_power_toggle', state: (fr) => { const p = power(fr); if (!p) return 'unknown'; return ALL_POWER.every((k) => p[k]) ? 'on' : 'off'; } },
  { id: 'power_engines', group: 'Power', label: 'ENGINES', long: 'Engine power', action: 'v_power_toggle_thrusters', state: (fr) => onOff(bool(power(fr), 'engines')) },
  { id: 'power_shields', group: 'Power', label: 'SHIELDS', long: 'Shield power', action: 'v_power_toggle_shields', state: (fr) => onOff(bool(power(fr), 'shield_generators')) },
  { id: 'power_weapons', group: 'Power', label: 'WEAPONS', long: 'Weapon power', action: 'v_power_toggle_weapons', state: (fr) => onOff(bool(power(fr), 'weapons')) },
  { id: 'decoupled', group: 'Flight assist', label: 'DECOUPLE', long: 'Decoupled mode', action: 'v_ifcs_vector_decoupling_toggle', state: (fr) => { const s = settings(fr); if (!s) return 'unknown'; const c = availability(s, 'ifcs_coupled'); return c === 'on' ? 'off' : c === 'off' ? 'on' : c; } },
  { id: 'esp', group: 'Flight assist', label: 'ESP', long: 'Enhanced stick precision', action: 'v_ifcs_toggle_esp', state: (fr) => availability(settings(fr), 'ifcs_esp'), engaged: inEffect('ifcs_esp') },
  { id: 'gsafe', group: 'Flight assist', label: 'G-SAFE', long: 'G-Safe', action: 'v_ifcs_toggle_gforce_safety', state: (fr) => availability(settings(fr), 'ifcs_g_safe'), engaged: inEffect('ifcs_g_safe') },
  { id: 'cruise', group: 'Flight assist', label: 'CRUISE', long: 'Cruise control', action: 'v_ifcs_throttle_swap_mode', state: (fr) => availability(settings(fr), 'ifcs_cruise_mode'), engaged: inEffect('ifcs_cruise_mode') },
  { id: 'speed_limiter', group: 'Flight assist', label: 'SPD LIMIT', long: 'Speed limiter', action: 'v_ifcs_speed_limiter_toggle', state: (fr) => availability(settings(fr), 'ifcs_speed_limiter'), engaged: inEffect('ifcs_speed_limiter') },
  { id: 'prox_assist', group: 'Flight assist', label: 'PROXIMITY', long: 'Proximity assist', action: 'v_ifcs_proximity_assist_toggle', state: (fr) => availability(settings(fr), 'ifcs_proximity_assist'), engaged: inEffect('ifcs_proximity_assist') },
  { id: 'gravity_comp', group: 'Flight assist', label: 'GRAV COMP', long: 'Gravity compensation', action: 'v_ifcs_gravity_compensation_toggle', state: (fr) => availability(settings(fr), 'ifcs_gravity_compensation'), engaged: inEffect('ifcs_gravity_compensation') },
  { id: 'wind_comp', group: 'Flight assist', label: 'WIND COMP', long: 'Wind compensation', action: 'v_ifcs_wind_compensation_toggle', state: (fr) => availability(settings(fr), 'ifcs_wind_compensation'), engaged: inEffect('ifcs_wind_compensation') },
  { id: 'stability', group: 'Flight assist', label: 'STABILITY', long: 'Stability assist', action: 'v_ifcs_stability_toggle', state: (fr) => availability(settings(fr), 'ifcs_stability'), engaged: inEffect('ifcs_stability') },
  { id: 'surfaces', group: 'Flight assist', label: 'SURFACES', long: 'Control surfaces (command)', action: 'v_ifcs_command_toggle', state: (fr) => availability(settings(fr), 'ifcs_command_behaviour'), engaged: inEffect('ifcs_command_behaviour') },
  { id: 'ifcs_core', group: 'Flight assist', label: 'IFCS CORE', long: 'IFCS core', action: 'v_ifcs_core_toggle', state: (fr) => availability(settings(fr), 'ifcs_core'), engaged: inEffect('ifcs_core') },
  { id: 'night_vision', group: 'Ship', label: 'NIGHT VIS', long: 'Night vision (light amplification)', action: 'v_light_amplification_toggle', state: (fr) => { if (fr && fr.turret) return onOff(!!fr.turret.light_amplification); const s = settings(fr); return s ? onOff(!!s.flight_light_amplification) : 'unknown'; } },
  { id: 'gimbals', group: 'Weapons', label: 'GIMBALS', long: 'Gimbal lock (ON = gimbals free)', action: 'v_weapon_gimbals_state_toggle', on: 'FREE', off: 'LOCKED', state: (fr) => { const w = weapons(fr); const s = w && w.settings; if (!w) return 'unknown'; return s && s.gimbals_locked ? 'off' : 'on'; } },
  { id: 'stagger', group: 'Weapons', label: 'STAGGER', long: 'Staggered fire', action: 'v_weapon_staggered_fire_toggle', state: (fr) => { const w = weapons(fr); if (!w) return 'unknown'; return onOff(!!(w.settings && w.settings.staggered_fire)); } },
  { id: 'precision_lines', group: 'Weapons', label: 'PREC LINE', long: 'Precision lines', action: 'v_weapon_pip_prec_line_toggle', state: (fr) => { const w = weapons(fr); if (!w) return 'unknown'; return onOff(!!(w.settings && w.settings.precision_lines)); } },
];

// --- Warning lamps -----------------------------------------------------------------------

const LAMPS = [
  { id: 'pwr', label: 'PWR', long: 'Power' },
  { id: 'wpn', label: 'WPN', long: 'Weapons' },
  { id: 'thr', label: 'THR', long: 'Thrusters' },
  { id: 'shld', label: 'SHLD', long: 'Shields' },
  { id: 'cool', label: 'COOL', long: 'Coolers' },
  { id: 'qdrv', label: 'QDRV', long: 'Quantum drive' },
  { id: 'radr', label: 'RADR', long: 'Radar' },
  { id: 'prox', label: 'PROX', long: 'Proximity' },
  { id: 'hit', label: 'HIT', long: 'Taking hits' },
  { id: 'misl', label: 'MISL', long: 'Missile lock' },
];

function lampState(fr, id) {
  const v = vehicle(fr);
  if (!v || !v.annunciators) return 'unknown';
  return stripEnum('ANNUNCIATOR_STATE_')(v.annunciators[id] ?? 'ANNUNCIATOR_STATE_UNSPECIFIED');
}

// --- Modes -------------------------------------------------------------------------------

function masterMode(fr) {
  const v = vehicle(fr);
  if (!v || !v.master_mode) return undefined;
  return {
    mode: stripEnum('VEHICLE_MASTER_MODE_')(v.master_mode.mode ?? 'VEHICLE_MASTER_MODE_UNSPECIFIED'),
    spooled: !!v.master_mode.spooled,
  };
}

function quantum(fr) {
  const v = vehicle(fr);
  if (!v || !v.quantum_travel) return undefined;
  const q = v.quantum_travel;
  return {
    state: stripEnum('QUANTUM_TRAVEL_STATE_')(q.state ?? 'QUANTUM_TRAVEL_STATE_UNSPECIFIED'),
    spool: num(q, 'spool_ratio'),
    calibration: num(q, 'calibration_ratio'),
    destination: (q.destination && q.destination.display_name) || '',
    eta: q.eta_seconds,
    distance: q.remaining_distance_m,
  };
}

function boost(fr) {
  const i = inst(fr);
  if (!i || !i.boost) return undefined;
  return {
    engaged: !!i.boost.engaged,
    output: num(i.boost, 'output'),
    reserves: num(i.boost, 'reserves'),
    critical: !!i.boost.critical,
  };
}

const findReadout = (id) => READOUTS.find((r) => r.id === id);
const findToggle = (id) => TOGGLES.find((t) => t.id === id);

module.exports = {
  READOUTS,
  STATUS,
  TOGGLES,
  LAMPS,
  findReadout,
  findToggle,
  shieldFaces,
  lampState,
  masterMode,
  quantum,
  boost,
  vehicle,
  debug,
  astate,
  stripEnum,
  enumIn,
};
