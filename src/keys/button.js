'use strict';
// Game Action: one press sends one game action, such as Flight Ready, ATC or Ping. Actions
// that can't be undone (self destruct, eject, exit seat, jettison) fire only after a
// 1.5 second hold. A holdable action (Ping, Scan) can be held in the game for a set time.

const svg = require('../svg');
const actions = require('../actions');
const { linkWord, border } = require('./common');
const { C } = svg;

const FLASH_MS = 600;

const actionOf = (settings) => (typeof settings.gameAction === 'string' ? settings.gameAction : '');

function labelOf(settings) {
  const custom = typeof settings.label === 'string' ? settings.label.trim() : '';
  return (custom || actions.labelFor(actionOf(settings))).toUpperCase();
}

module.exports = {
  id: 'button',
  defaults: { gameAction: 'v_flightready', label: '', holdMs: 0 },
  render(view) {
    const s = view.settings;
    const name = actionOf(s);
    const label = labelOf(s);
    const confirm = actions.HOLD_TO_CONFIRM.has(name);
    const now = view.now;
    const local = view.local;

    let fill = '#0f1923';
    let edge = border(view);
    let textColor = C.text;
    let footer = '';
    let footerColor = C.label;

    const status = linkWord(view);
    if (status && !view.stale) {
      textColor = C.dim;
      footer = status.word;
      footerColor = status.color;
    } else if (view.live && name && !view.allowed(name)) {
      textColor = C.dim;
      footer = 'NOT ALLOWED';
      footerColor = C.dim;
    } else if (confirm) {
      footer = 'HOLD 1.5 S';
      footerColor = C.amber;
    }

    if (local.holdingSince && confirm) {
      const p = Math.min(1, (now - local.holdingSince) / actions.CONFIRM_MS);
      edge = C.amber;
      footer = '';
      fill = '#2a1d06';
      const body =
        svg.rect(14, 14, 116, 116, { fill, rx: 12 }) +
        lines(label, textColor) +
        svg.bar(22, 116, 100, 8, p, C.amber);
      return svg.key(body, { width: view.w, height: view.h, border: edge, borderWidth: 4 });
    }
    if (local.okUntil > now) {
      fill = '#0f3a22';
      edge = C.green;
    } else if (local.failUntil > now) {
      fill = '#3a1010';
      edge = C.red;
      footer = local.failWord || 'FAILED';
      footerColor = C.red;
    } else if (local.hintUntil > now) {
      footer = 'KEEP HOLDING';
      footerColor = C.amber;
    }

    const body =
      svg.rect(14, 14, 116, 116, { fill, rx: 12 }) +
      lines(label, textColor) +
      (footer ? svg.fitText(72, 120, footer, { max: 14, width: 108, fill: footerColor }) : '');
    return svg.key(body, { width: view.w, height: view.h, border: edge, borderWidth: local.okUntil > now || local.failUntil > now ? 4 : 2 });
  },
  keyDown(ctx) {
    const name = actionOf(ctx.settings);
    if (!actions.HOLD_TO_CONFIRM.has(name)) return;
    ctx.local.holdingSince = Date.now();
    clearTimeout(ctx.local.confirmTimer);
    ctx.local.confirmTimer = setTimeout(async () => {
      ctx.local.holdingSince = 0;
      ctx.local.confirmed = true;
      await fire(ctx, name, 0);
    }, actions.CONFIRM_MS);
  },
  async keyUp(ctx) {
    const name = actionOf(ctx.settings);
    if (actions.HOLD_TO_CONFIRM.has(name)) {
      clearTimeout(ctx.local.confirmTimer);
      const confirmed = ctx.local.confirmed;
      ctx.local.confirmed = false;
      if (!confirmed) {
        ctx.local.holdingSince = 0;
        ctx.local.hintUntil = Date.now() + 1200;
      }
      return;
    }
    await fire(ctx, name, Number(ctx.settings.holdMs) || 0);
  },
};

function lines(label, color) {
  const parts = svg.wrap(label, 10, 2);
  const size = Math.min(26, ...parts.map((p) => svg.fitSize(p, 26, 104)));
  const top = parts.length === 1 ? 80 : 66;
  return parts.map((p, i) => svg.text(72, top + i * (size + 4), p, { size, fill: color })).join('');
}

async function fire(ctx, name, holdMs) {
  const result = await ctx.trigger(name, holdMs, { quiet: true });
  const now = Date.now();
  if (result === true) ctx.local.okUntil = now + FLASH_MS;
  else {
    ctx.local.failUntil = now + 1500;
    ctx.local.failWord = typeof result === 'string' ? result : 'FAILED';
  }
}
