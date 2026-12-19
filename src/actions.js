'use strict';
// Short key labels for the game's actions. The game itself is the authority on which actions
// exist: the plugin asks it (ListTriggerableActions) and offers that list. This table only
// gives the common ones a readable name, and lists them for when the game isn't running.

const LABELS = {
  v_flightready: 'FLIGHT READY',
  v_toggle_landing_system: 'GEAR',
  v_deploy_landing_system: 'GEAR DOWN',
  v_retract_landing_system: 'GEAR UP',
  v_lights: 'LIGHTS',
  v_lights_on: 'LIGHTS ON',
  v_lights_off: 'LIGHTS OFF',
  v_atc_request: 'ATC',
  v_atc_loading_area_request: 'ATC CARGO',
  v_toggle_docking_request: 'DOCKING',
  v_toggle_qdrive_engagement: 'QUANTUM',
  v_set_quantum_mode: 'QT MODE',
  v_master_mode_cycle: 'MODE',
  v_master_mode_set_nav: 'NAV MODE',
  v_master_mode_set_scm: 'SCM MODE',
  v_power_toggle: 'POWER',
  v_power_set_on: 'POWER ON',
  v_power_set_off: 'POWER OFF',
  v_power_toggle_shields: 'SHIELDS',
  v_power_toggle_thrusters: 'ENGINES',
  v_power_toggle_weapons: 'WEAPONS',
  v_open_all_doors: 'OPEN DOORS',
  v_close_all_doors: 'CLOSE DOORS',
  v_toggle_all_doors: 'DOORS',
  v_lock_all_doors: 'LOCK DOORS',
  v_unlock_all_doors: 'UNLOCK DOORS',
  v_toggle_all_doorlocks: 'DOOR LOCKS',
  v_lock_all_ports: 'LOCK PORTS',
  v_unlock_all_ports: 'UNLOCK PORTS',
  v_toggle_all_portlocks: 'PORT LOCKS',
  v_invoke_ping: 'PING',
  v_target_hail: 'HAIL',
  v_starmap: 'STARMAP',
  mobiglas: 'MOBIGLAS',
  toggleEquipHelmet: 'HELMET',
  toggle_flashlight: 'FLASHLIGHT',
  visor_wipe: 'VISOR WIPE',
  pc_pit_inventory: 'INVENTORY',
  v_light_amplification_toggle: 'NIGHT VISION',
  v_ifcs_vector_decoupling_toggle: 'DECOUPLE',
  v_ifcs_toggle_esp: 'ESP',
  v_ifcs_toggle_gforce_safety: 'G-SAFE',
  v_ifcs_speed_limiter_toggle: 'SPEED LIMIT',
  v_ifcs_speed_limiter_up: 'LIMIT UP',
  v_ifcs_speed_limiter_down: 'LIMIT DOWN',
  v_ifcs_proximity_assist_toggle: 'PROXIMITY',
  v_ifcs_throttle_swap_mode: 'CRUISE',
  v_ifcs_reset_gmeter_max: 'RESET G',
  v_flight_advanced_hud_toggle: 'ADV HUD',
  v_vtol_toggle: 'VTOL',
  v_set_flight_mode: 'FLIGHT SEAT',
  v_set_guns_mode: 'GUNS SEAT',
  v_set_mining_mode: 'MINING',
  v_set_salvage_mode: 'SALVAGE',
  v_set_scan_mode: 'SCANNING',
  v_set_refuel_mode: 'REFUEL',
  v_operator_mode_cycle_forward: 'SEAT MODE +',
  v_operator_mode_cycle_back: 'SEAT MODE -',
  v_scanning_trigger_scan: 'SCAN',
  v_weapon_gimbals_state_toggle: 'GIMBALS',
  v_weapon_staggered_fire_toggle: 'STAGGER',
  v_toggle_mining_laser_type: 'LASER TYPE',
  v_mining_use_consumable1: 'MODULE 1',
  v_mining_use_consumable2: 'MODULE 2',
  v_mining_use_consumable3: 'MODULE 3',
  v_jettison_volatile_cargo: 'JETTISON',
  v_eject: 'EJECT',
  v_emergency_exit: 'EXIT SEAT',
  v_self_destruct: 'SELF DESTRUCT',
  foip_pushtotalk: 'PUSH TO TALK',
  foip_pushtotalk_proximity: 'PTT LOCAL',
  foip_cyclechannel: 'VOICE CHAN',
  headtrack_recenter_device: 'RECENTER',
  emote_wave: 'WAVE',
  emote_salute: 'SALUTE',
  emote_dance: 'DANCE',
  emote_cheer: 'CHEER',
  emote_point: 'POINT',
  emote_laugh: 'LAUGH',
  emote_bow: 'BOW',
  emote_clap: 'CLAP',
};

// Offered when the game isn't running, grouped as the game groups them.
const OFFLINE_LIST = [
  ['spaceship_general', ['v_flightready', 'v_self_destruct']],
  ['spaceship_movement', ['v_toggle_landing_system', 'v_atc_request', 'v_atc_loading_area_request', 'v_master_mode_cycle', 'v_master_mode_set_nav', 'v_master_mode_set_scm', 'v_ifcs_vector_decoupling_toggle', 'v_ifcs_toggle_esp', 'v_ifcs_toggle_gforce_safety', 'v_ifcs_speed_limiter_toggle', 'v_ifcs_proximity_assist_toggle', 'v_ifcs_throttle_swap_mode', 'v_flight_advanced_hud_toggle', 'v_vtol_toggle']],
  ['spaceship_quantum', ['v_toggle_qdrive_engagement']],
  ['spaceship_docking', ['v_toggle_docking_request']],
  ['spaceship_power', ['v_power_toggle', 'v_power_toggle_shields', 'v_power_toggle_thrusters', 'v_power_toggle_weapons']],
  ['spaceship_radar', ['v_invoke_ping']],
  ['spaceship_target_hailing', ['v_target_hail']],
  ['lights_controller', ['v_lights']],
  ['seat_general', ['v_toggle_all_doors', 'v_toggle_all_doorlocks', 'v_toggle_all_portlocks', 'v_light_amplification_toggle', 'v_set_flight_mode', 'v_set_guns_mode', 'v_set_mining_mode', 'v_set_salvage_mode', 'v_set_scan_mode', 'v_eject', 'v_emergency_exit']],
  ['player', ['mobiglas', 'v_starmap', 'toggleEquipHelmet', 'toggle_flashlight', 'visor_wipe']],
  ['player_emotes', ['emote_wave', 'emote_salute', 'emote_dance', 'emote_cheer']],
];

// Actions the game lets a client hold for a set time (the game's own list wins when linked).
const HOLDABLE = new Set(['foip_pushtotalk', 'foip_pushtotalk_proximity', 'foip_viewownplayer', 'v_ifcs_speed_limiter_up', 'v_ifcs_speed_limiter_down', 'v_invoke_ping', 'v_scanning_trigger_scan']);

// These fire only after the key is held for 1.5 seconds.
const HOLD_TO_CONFIRM = new Set(['v_self_destruct', 'v_eject', 'v_emergency_exit', 'v_jettison_volatile_cargo']);
const CONFIRM_MS = 1500;

function labelFor(name) {
  if (!name || typeof name !== 'string') return 'ACTION';
  if (Object.prototype.hasOwnProperty.call(LABELS, name)) return LABELS[name];
  return name
    .replace(/^v_/, '')
    .replace(/^emote_/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .toUpperCase();
}

const GROUP_NAMES = {
  spaceship_general: 'Ship',
  spaceship_movement: 'Flight',
  spaceship_quantum: 'Quantum',
  spaceship_docking: 'Docking',
  spaceship_power: 'Power',
  spaceship_radar: 'Radar',
  spaceship_scanning: 'Scanning',
  spaceship_mining: 'Mining',
  spaceship_salvage: 'Salvage',
  spaceship_weapons: 'Weapons',
  spaceship_target_hailing: 'Comms',
  lights_controller: 'Lights',
  seat_general: 'Seat and doors',
  player: 'Player',
  player_choice: 'Player',
  player_emotes: 'Emotes',
  player_input_optical_tracking: 'Voice and head tracking',
};

module.exports = { LABELS, OFFLINE_LIST, HOLDABLE, HOLD_TO_CONFIRM, CONFIRM_MS, labelFor, GROUP_NAMES };
