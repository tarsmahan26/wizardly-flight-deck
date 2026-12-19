'use strict';
// The suggested Stream Dock M18 layout: three pages of 5 x 3 keys. Each entry is the action
// (the last part of its UUID), its settings, and a short note for the layout guide.

const A = (gameAction, label = '') => ({ type: 'button', settings: { gameAction, label, holdMs: 0 } });
const S = (field) => ({ type: 'toggle', settings: { field } });
const R = (field) => ({ type: 'readout', settings: { field } });
const ST = (field) => ({ type: 'status', settings: { field } });

const PAGES = [
  {
    name: 'Flight',
    keys: [
      [{ type: 'link', settings: {} }, ST('shields'), ST('hull'), ST('h2_fuel'), ST('qt_fuel')],
      [{ type: 'boost', settings: {} }, R('speed'), { type: 'mode', settings: { press: 'cycle' } }, { type: 'quantum', settings: { press: 'toggle' } }, { type: 'warnings', settings: { lamp: 'all' } }],
      [A('v_flightready'), S('gear'), S('lights'), S('doors'), S('door_locks')],
    ],
  },
  {
    name: 'Systems',
    keys: [
      [S('power_all'), S('power_shields'), S('power_engines'), S('power_weapons'), S('decoupled')],
      [S('esp'), S('gsafe'), S('cruise'), S('speed_limiter'), S('prox_assist')],
      [A('v_atc_request'), A('v_toggle_docking_request'), A('v_invoke_ping'), S('night_vision'), A('v_starmap')],
    ],
  },
  {
    name: 'Pilot and stream',
    keys: [
      [R('uec'), R('crimestat'), R('location'), R('mission'), R('mission_time')],
      [R('health'), R('oxygen'), R('jurisdiction'), R('armistice'), R('alt')],
      [R('fps'), R('ping'), R('server_fps'), R('shard'), { type: 'link', settings: {} }],
    ],
  },
];

module.exports = { PAGES };
