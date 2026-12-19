/* Wizardly Flight Deck settings panel (Property Inspector) for VSD Craft.
 * One page serves every key type. VSD Craft opens it and calls
 * connectElgatoStreamDeckSocket(port, uuid, registerEvent, appInfo, actionInfo).
 * Per-key options go to setSettings; the game link options are shared by every key and go to
 * setGlobalSettings, and to the plugin straight away so it can reconnect. */
(function () {
  'use strict';

  var DATA = window.FD_DATA || { readouts: [], status: [], toggles: [], lamps: [], offlineActions: [], holdToConfirm: [], holdable: [], version: '' };
  var PREFIX = 'com.wizardlygaming.streamdock.flightdeck.';

  var ws = null;
  var uuid = '';
  var action = '';
  var type = '';
  var settings = {};
  var globals = {};
  var gotGlobals = false;
  var report = null; // the plugin's last status report
  var saveTimer = null;
  var globalsTimer = null;

  var $ = function (id) { return document.getElementById(id); };
  // Settings come from a file VSD Craft keeps; anything that isn't a plain object counts as empty.
  function plain(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  function own(table, name) { return typeof name === 'string' && Object.prototype.hasOwnProperty.call(table, name) ? table[name] : undefined; }
  function show(id, on) { $(id).hidden = !on; }
  function send(obj) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
  }
  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (text !== undefined) e.textContent = text;
    return e;
  }

  // ---- What each key type offers ------------------------------------------------------

  var ABOUT = {
    boost: 'Shows your boost reserve: READY, SPOOL, BOOSTING, LOW and RECHARGE. Nothing to set.',
    status: 'A level ring with warning colours: amber when low, red when critical.',
    toggle: 'Shows the real state from the game and flips it when pressed. The border glows amber until the game confirms.',
    quantum: 'Shows spool and calibration, then the countdown and distance while travelling, with quantum fuel along the bottom.',
    mode: 'Shows NAV or SCM, amber while the ship spools between them.',
    warnings: 'Your ship\'s warning lights. Amber is a minor fault, red is a major one.',
    readout: 'One live number or word from the game.',
    button: 'Sends one game action. It works without any keybinds in the game.',
    link: 'Shows whether the plugin is talking to the game, and why not. Press it to retry right away.',
  };
  var TITLES = {
    boost: 'Boost', status: 'Ship Status', toggle: 'Ship Switch', quantum: 'Quantum Drive', mode: 'Master Mode',
    warnings: 'Warning Lights', readout: 'Readout', button: 'Game Action', link: 'Game Link',
  };
  var DEFAULTS = {
    status: { field: 'shields' }, toggle: { field: 'gear' }, quantum: { press: 'toggle' }, mode: { press: 'cycle' },
    warnings: { lamp: 'all' }, readout: { field: 'speed' }, button: { gameAction: 'v_flightready', label: '', holdMs: 0 },
  };
  var PRESS = {
    quantum: [
      ['toggle', 'Engage or disengage the quantum drive'],
      ['mode', 'Switch the seat to Quantum Travel mode'],
      ['none', 'Nothing (display only)'],
    ],
    mode: [
      ['cycle', 'Switch between NAV and SCM'],
      ['nav', 'Set NAV mode'],
      ['scm', 'Set SCM mode'],
      ['none', 'Nothing (display only)'],
    ],
  };

  function fillGrouped(select, items, value) {
    select.innerHTML = '';
    var groups = Object.create(null);
    var order = [];
    items.forEach(function (it) {
      var g = String(it.group || '');
      if (!groups[g]) { groups[g] = []; order.push(g); }
      groups[g].push(it);
    });
    order.forEach(function (g) {
      var parent = select;
      if (g) { parent = el('optgroup', { label: g }); select.appendChild(parent); }
      groups[g].forEach(function (it) { parent.appendChild(el('option', { value: it.id }, it.long || it.label || it.id)); });
    });
    select.value = value;
    if (select.value !== value && select.options.length) select.selectedIndex = 0;
  }

  function current(key) {
    var d = DEFAULTS[type] || {};
    return settings[key] !== undefined ? settings[key] : d[key];
  }

  function renderKeyOptions() {
    $('key-title').textContent = TITLES[type] || 'Key';
    $('key-about').textContent = ABOUT[type] || '';
    show('row-field', false);
    show('field-note', false);
    show('row-press', false);
    show('game-action', false);

    if (type === 'status' || type === 'toggle' || type === 'readout' || type === 'warnings') {
      var items;
      var label = 'Show';
      var key = 'field';
      if (type === 'status') items = DATA.status;
      if (type === 'toggle') { items = DATA.toggles; label = 'Ship system'; }
      if (type === 'readout') { items = DATA.readouts; label = 'Value'; }
      if (type === 'warnings') {
        key = 'lamp';
        items = [{ id: 'all', long: 'All ten lights' }].concat(DATA.lamps.map(function (l) { return { id: l.id, long: l.long + ' (' + l.label + ')', group: 'One light, large' }; }));
      }
      $('field-label').textContent = label;
      $('field').dataset.key = key;
      fillGrouped($('field'), items, current(key));
      show('row-field', true);
      updateFieldNote();
    }

    if (type === 'quantum' || type === 'mode') {
      var sel = $('press');
      sel.innerHTML = '';
      PRESS[type].forEach(function (p) { sel.appendChild(el('option', { value: p[0] }, p[1])); });
      sel.value = current('press');
      show('row-press', true);
    }

    if (type === 'button') {
      renderActionList();
      show('game-action', true);
    }
  }

  function updateFieldNote() {
    var note = '';
    if (type === 'readout') {
      var r = DATA.readouts.filter(function (x) { return x.id === $('field').value; })[0];
      if (r && r.needsDebug) note = 'This one needs Game Telemetry Debug Info set to Yes in the game options.';
      if (r && r.needs === 'contract') note = 'Shows the mission you are tracking in the mobiGlas.';
    }
    if (type === 'toggle') {
      var t = DATA.toggles.filter(function (x) { return x.id === $('field').value; })[0];
      if (t && t.note) note = t.note;
    }
    $('field-note').textContent = note;
    show('field-note', !!note);
  }

  // The game's own action list when linked, else the built-in one.
  function actionList() {
    var list = report && Array.isArray(report.actions) ? report.actions.filter(function (a) { return a && typeof a.name === 'string' && a.name; }) : [];
    return list.length ? list : DATA.offlineActions;
  }

  function isHoldable(name) {
    var list = actionList();
    for (var i = 0; i < list.length; i++) if (list[i].name === name) return !!list[i].holdable;
    return DATA.holdable.indexOf(name) >= 0;
  }

  function labelFor(name) {
    var list = actionList();
    for (var i = 0; i < list.length; i++) if (list[i].name === name && typeof list[i].label === 'string' && list[i].label) return list[i].label;
    var known = DATA.labels && own(DATA.labels, name);
    if (known) return known;
    return String(name || 'ACTION').replace(/^v_/, '').replace(/^emote_/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toUpperCase();
  }

  function renderActionList() {
    var sel = $('gameAction');
    var value = current('gameAction') || '';
    var list = actionList().slice().sort(function (a, b) {
      return String(a.group || '').localeCompare(String(b.group || '')) || labelFor(a.name).localeCompare(labelFor(b.name));
    });
    var items = list.map(function (a) {
      var nice = labelFor(a.name);
      nice = (nice.charAt(0) + nice.slice(1).toLowerCase()).replace(/\b(atc|esp|qt|hud|ptt|vtol|nav|scm)\b/gi, function (w) { return w.toUpperCase(); });
      return { id: a.name, group: typeof a.group === 'string' && a.group ? a.group : 'Other', long: nice + '  (' + a.name + ')' };
    });
    var known = items.some(function (it) { return it.id === value; });
    items.push({ id: '__custom', group: 'Other', long: 'Type an action name…' });
    fillGrouped(sel, items, known || !value ? value : '__custom');
    if (!known && value) $('customAction').value = value;
    show('row-custom', sel.value === '__custom');
    $('label').value = typeof settings.label === 'string' ? settings.label : '';
    updateActionExtras();
    var fromGame = report && report.fromGame;
    $('list-note').textContent = fromGame
      ? 'This list comes from the game, so every action in it works.'
      : 'Start the game with Game Telemetry on to see its full action list. The game must also have Game Telemetry Actions set to Yes.';
  }

  function selectedAction() {
    var v = $('gameAction').value;
    return v === '__custom' ? $('customAction').value.trim() : v;
  }

  function updateActionExtras() {
    var name = selectedAction();
    $('label').placeholder = labelFor(name);
    var holdable = isHoldable(name);
    show('row-hold', holdable);
    $('holdMs').value = String(holdable ? Number(current('holdMs')) || 0 : 0);
    if ($('holdMs').selectedIndex < 0) $('holdMs').value = '0';
    show('confirm-note', DATA.holdToConfirm.indexOf(name) >= 0);
  }

  // ---- Saving -------------------------------------------------------------------------

  // What the player chose is saved, even if VSD Craft sends settings again in the meantime.
  function saveSettings() {
    var toSave = Object.assign({}, settings);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      send({ event: 'setSettings', context: uuid, payload: toSave });
    }, 150);
  }

  function readKeyOptions() {
    if (!$('row-field').hidden) settings[$('field').dataset.key || 'field'] = $('field').value;
    if (!$('row-press').hidden) settings.press = $('press').value;
    if (type === 'button') {
      settings.gameAction = selectedAction();
      settings.label = $('label').value.trim();
      settings.holdMs = isHoldable(settings.gameAction) ? Number($('holdMs').value) || 0 : 0;
    }
    saveSettings();
  }

  function readGlobals() {
    var port = parseInt($('port').value, 10);
    var toSave = {
      passphrase: $('passphrase').value.trim(),
      port: port >= 1024 && port <= 65535 ? port : '', // the game takes 1024 to 65535
      gameFolder: $('gameFolder').value.trim(),
      debugLog: $('debugLog').checked,
    };
    globals = toSave;
    clearTimeout(globalsTimer);
    globalsTimer = setTimeout(function () {
      send({ event: 'setGlobalSettings', context: uuid, payload: toSave });
      send({ event: 'sendToPlugin', action: action, context: uuid, payload: { type: 'globals', settings: toSave } });
    }, 400);
  }

  function showGlobals() {
    if (document.activeElement && document.activeElement.closest && document.activeElement.closest('#link-section')) return;
    var port = parseInt(globals.port, 10);
    var hasPort = port >= 1024 && port <= 65535;
    var folder = typeof globals.gameFolder === 'string' ? globals.gameFolder : '';
    $('passphrase').value = typeof globals.passphrase === 'string' ? globals.passphrase : '';
    $('port').value = hasPort ? String(port) : '';
    $('gameFolder').value = folder;
    $('debugLog').checked = globals.debugLog === true;
    if (hasPort || folder || globals.debugLog === true) $('advanced').open = true;
  }

  // ---- Status from the plugin ---------------------------------------------------------

  var STATUS = {
    starting: ['', 'Starting up…'],
    'game-off': ['', 'Star Citizen isn\'t running.'],
    'telemetry-off': ['amber', 'The game is running, but its telemetry link isn\'t open.'],
    'no-passphrase': ['amber', 'Can\'t find your telemetry passphrase.'],
    'bad-passphrase': ['red', 'The game turned down the passphrase.'],
    connecting: ['cyan', 'Connecting to the game…'],
    waiting: ['cyan', 'The game is still starting up. Waiting…'],
    error: ['red', 'The link failed. Something else may be using the port.'],
    stale: ['amber', 'Linked, but the game has sent no new data for 5 seconds. It may be busy or frozen.'],
  };

  var ENABLE_STEPS =
    '<ol><li>In Star Citizen, open <b>Options</b>, then <b>Comms, FOIP, VR &amp; Head Tracking</b>.</li>' +
    '<li>Set <b>Game Telemetry</b> to <b>Yes</b>.</li>' +
    '<li>For keys that press things, also set <b>Game Telemetry Actions</b> to <b>Yes</b>.</li>' +
    '<li>Press <b>Retry link</b> below.</li></ol>';

  function renderStatus() {
    var link = report && report.link && typeof report.link === 'object' ? report.link : { state: 'starting' };
    var state = link.state;
    var dot = '';
    var text = '';
    var help = '';
    if (state === 'live') {
      dot = 'green';
      text = 'Linked to Star Citizen' + (typeof report.ship === 'string' && report.ship ? ', flying the ' + report.ship : '') + '.';
      if (report.actionsBlocked) {
        dot = 'amber';
        text += ' Game actions are off.';
        help = 'Keys can show data, but can\'t press anything. In the game options, set <b>Game Telemetry Actions</b> to <b>Yes</b>.';
      }
    } else {
      var s = own(STATUS, state) || ['', 'Not linked.'];
      dot = s[0];
      text = s[1];
      var port = Number(report && report.port) || 2942;
      if (state === 'error' && link.detail === 'not the game') text = 'Another app is using port ' + port + ', so the plugin can\'t reach the game there.';
      if (state === 'game-off') help = 'Start the game. The keys light up by themselves once you are in.';
      if (state === 'telemetry-off') help = 'If the game is still loading, give it a minute. Otherwise:' + ENABLE_STEPS;
      if (state === 'no-passphrase') {
        help = 'The plugin looks for it in your game profile. Make sure <b>Game Telemetry</b> is <b>Yes</b> in the game options, then press <b>Retry link</b>. ' +
          'If it still can\'t find it, click <b>Game Telemetry Passphrase</b> in the same options page, copy it, and paste it in the box below.';
      }
      if (state === 'bad-passphrase') {
        help = link.detail === 'settings'
          ? 'The passphrase typed below doesn\'t match the game. Clear the box to let the plugin find it, or copy it again from the game options.'
          : 'The plugin checks your game profile again every few seconds, so a passphrase you regenerated in the game is picked up by itself once the game saves it. ' +
            'If this stays red, click <b>Game Telemetry Passphrase</b> in the game options, copy it, and paste it in the box below.';
      }
      if (state === 'error') {
        if (link.detail !== 'not the game') help = 'If you changed the port in the game, set the same port under Advanced. Turning on the detailed log helps with bug reports.';
        else if (port === 2942) help = 'Close the other app that uses port 2942, then press <b>Retry link</b>. If you changed the game\'s telemetry port, set the same port under Advanced.';
        else help = 'Check the port under Advanced. It must be the game\'s telemetry port, which is 2942 unless you changed it in the game.';
      }
    }
    $('status-dot').className = 'dot' + (dot ? ' ' + dot : '');
    $('status-text').textContent = text;
    $('help').innerHTML = help;
    show('help', !!help);
  }

  // ---- Messages from VSD Craft --------------------------------------------------------

  function onMessage(evt) {
    var msg;
    try { msg = JSON.parse(evt.data); } catch (e) { return; }
    if (!msg || typeof msg !== 'object') return;
    var p = plain(msg.payload);
    if (msg.event === 'didReceiveSettings') {
      settings = plain(p.settings);
      renderKeyOptions();
    } else if (msg.event === 'didReceiveGlobalSettings') {
      globals = plain(p.settings);
      gotGlobals = true;
      showGlobals();
    } else if (msg.event === 'sendToPropertyInspector') {
      if (p.type === 'status') {
        var hadGameList = report && report.fromGame;
        report = p;
        renderStatus();
        if (type === 'button' && !!p.fromGame !== !!hadGameList) renderActionList();
      }
    }
  }

  function connect(port, inUuid, registerEvent, appInfo, actionInfo) {
    uuid = inUuid;
    var info = {};
    try { info = typeof actionInfo === 'string' ? JSON.parse(actionInfo) : actionInfo || {}; } catch (e) { info = {}; }
    action = info && typeof info.action === 'string' ? info.action : '';
    type = action.indexOf(PREFIX) === 0 ? action.slice(PREFIX.length) : action.split('.').pop();
    settings = plain(info && info.payload && info.payload.settings);
    renderKeyOptions();
    renderStatus();

    ws = new WebSocket('ws://127.0.0.1:' + port);
    ws.onopen = function () {
      send({ event: registerEvent, uuid: uuid });
      send({ event: 'getGlobalSettings', context: uuid });
      send({ event: 'sendToPlugin', action: action, context: uuid, payload: { type: 'hello' } });
    };
    ws.onmessage = onMessage;
  }

  // ---- Wiring ---------------------------------------------------------------------------

  $('version').textContent = DATA.version ? 'v' + DATA.version : '';
  $('field').addEventListener('change', function () { updateFieldNote(); readKeyOptions(); });
  $('press').addEventListener('change', readKeyOptions);
  $('gameAction').addEventListener('change', function () {
    show('row-custom', $('gameAction').value === '__custom');
    updateActionExtras();
    readKeyOptions();
  });
  $('customAction').addEventListener('change', function () { updateActionExtras(); readKeyOptions(); });
  $('label').addEventListener('change', readKeyOptions);
  $('holdMs').addEventListener('change', readKeyOptions);

  // Saved when the box loses focus, and also a moment after typing or pasting stops, so a
  // pasted passphrase is kept even if the panel is closed straight away.
  var typingTimer = null;
  ['passphrase', 'port', 'gameFolder'].forEach(function (id) {
    $(id).addEventListener('change', function () { clearTimeout(typingTimer); readGlobals(); });
    $(id).addEventListener('input', function () {
      clearTimeout(typingTimer);
      typingTimer = setTimeout(readGlobals, 1500);
    });
  });
  $('debugLog').addEventListener('change', readGlobals);
  $('port').addEventListener('input', function () { this.value = this.value.replace(/[^0-9]/g, ''); });
  $('show-pass').addEventListener('click', function () {
    var input = $('passphrase');
    input.type = input.type === 'password' ? 'text' : 'password';
    this.textContent = input.type === 'password' ? 'Show' : 'Hide';
  });
  $('retry').addEventListener('click', function () {
    send({ event: 'sendToPlugin', action: action, context: uuid, payload: { type: 'retry' } });
    $('status-text').textContent = 'Retrying…';
  });

  window.connectElgatoStreamDeckSocket = connect;
  window.connectSocket = connect;
  window.FD_PI = { connect: connect, gotGlobals: function () { return gotGlobals; } };
})();
