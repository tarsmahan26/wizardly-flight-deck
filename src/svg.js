'use strict';
// SVG building blocks for key faces. VSD Craft draws keys with an SVG Tiny 1.2 renderer, so
// everything here sticks to plain shapes, paths and text with presentation attributes:
// no <style>, classes, filters, masks, clip paths or CSS.

const FONT = 'Bahnschrift';
const C = {
  bg: '#05080c',
  panel: '#0a1219',
  edge: '#1b2a37',
  label: '#8aa0b4',
  text: '#e9f3fb',
  dim: '#4f5e6c',
  faint: '#2a3846',
  track: '#16222d',
  cyan: '#38c8ff',
  green: '#35e07c',
  amber: '#ffb42a',
  red: '#ff3d3d',
  purple: '#b37cff',
};

// Text for the markup. Characters XML can't hold at all (control codes, half of a surrogate
// pair) are dropped, since one of them in a ship or place name would void the whole picture.
// So are other invisible controls that would show as a box or flip the text around.
const NOT_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const INVISIBLE = /[\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;
const esc = (s) =>
  String(s)
    .replace(NOT_XML, '')
    .replace(INVISIBLE, '')
    .replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

const r1 = (n) => Math.round(n * 10) / 10;

// Rough advance widths, in em, for a bold condensed sans. Erring wide keeps text inside the key.
function charWidth(ch) {
  if (ch === ' ') return 0.3;
  if ('MW%@'.includes(ch)) return 0.86;
  if ('mw'.includes(ch)) return 0.78;
  if ('Iil|.,:;!\'`'.includes(ch)) return 0.3;
  if ('1'.includes(ch)) return 0.5;
  if ('0123456789'.includes(ch)) return 0.58;
  if ('-+/\u00b0()[]'.includes(ch)) return 0.42;
  if ('\u2014'.includes(ch)) return 0.9;
  if (ch >= 'A' && ch <= 'Z') return 0.64;
  if (ch >= 'a' && ch <= 'z') return 0.54;
  return 0.66;
}

function textWidth(text, size) {
  let w = 0;
  for (const ch of String(text)) w += charWidth(ch);
  return w * size;
}

// The largest size up to `max` at which `text` fits in `width`.
function fitSize(text, max, width, min = 9) {
  const w = textWidth(text, 1);
  if (w <= 0) return max;
  return Math.max(min, Math.min(max, Math.floor(width / w)));
}

function text(x, y, content, { size = 18, fill = C.text, weight = 'bold', anchor = 'middle', opacity } = {}) {
  const op = opacity !== undefined ? ` fill-opacity="${opacity}"` : '';
  return `<text x="${r1(x)}" y="${r1(y)}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" fill="${fill}"${op} text-anchor="${anchor}">${esc(content)}</text>`;
}

// Text that shrinks to fit `width`, centred on x.
function fitText(x, y, content, { max = 40, width = 128, min = 9, ...rest } = {}) {
  const size = fitSize(content, max, width, min);
  return text(x, y, content, { size, ...rest });
}

// Splits text over up to `lines` lines of about `perLine` characters, breaking at spaces.
function wrap(content, perLine, lines = 2) {
  // A word too long to fit even in smaller type is cut into pieces.
  const maxWord = Math.max(perLine, Math.floor(perLine * 1.8));
  const words = String(content)
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((w) => (w.length > maxWord ? w.match(new RegExp(`.{1,${maxWord}}`, 'gu')) : [w]));
  const out = [];
  let line = '';
  for (const word of words) {
    if (!line) line = word;
    else if ((line + ' ' + word).length <= perLine) line += ' ' + word;
    else {
      out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  if (out.length > lines) {
    // More words than lines: end the last line with an ellipsis, cutting a letter only when
    // the line is already full.
    const kept = out.slice(0, lines);
    const last = kept[lines - 1];
    kept[lines - 1] = (last.length < perLine ? last : last.slice(0, perLine - 1)) + '\u2026';
    return kept;
  }
  return out;
}

function rect(x, y, w, h, { fill = 'none', stroke, strokeWidth, rx = 0, opacity } = {}) {
  const s = stroke ? ` stroke="${stroke}" stroke-width="${strokeWidth ?? 2}"` : '';
  const op = opacity !== undefined ? ` fill-opacity="${opacity}"` : '';
  const r = rx ? ` rx="${rx}" ry="${rx}"` : '';
  return `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(Math.max(0, w))}" height="${r1(Math.max(0, h))}"${r} fill="${fill}"${op}${s}/>`;
}

function circle(cx, cy, r, { fill = 'none', stroke, strokeWidth } = {}) {
  const s = stroke ? ` stroke="${stroke}" stroke-width="${strokeWidth ?? 2}"` : '';
  return `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(r)}" fill="${fill}"${s}/>`;
}

function line(x1, y1, x2, y2, { stroke = C.edge, strokeWidth = 2, cap = 'round' } = {}) {
  return `<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linecap="${cap}"/>`;
}

function path(d, { fill = 'none', stroke, strokeWidth, cap = 'round', join = 'round' } = {}) {
  const s = stroke ? ` stroke="${stroke}" stroke-width="${strokeWidth ?? 2}" stroke-linecap="${cap}" stroke-linejoin="${join}"` : '';
  return `<path d="${d}" fill="${fill}"${s}/>`;
}

function polar(cx, cy, r, deg) {
  const rad = ((deg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

// An arc from `from` to `to` degrees, clockwise, 0 at the top.
function arc(cx, cy, r, from, to, opts) {
  const sweep = Math.max(0.01, Math.min(359.99, to - from));
  const [x1, y1] = polar(cx, cy, r, from);
  const [x2, y2] = polar(cx, cy, r, from + sweep);
  const large = sweep > 180 ? 1 : 0;
  return path(`M ${r1(x1)} ${r1(y1)} A ${r1(r)} ${r1(r)} 0 ${large} 1 ${r1(x2)} ${r1(y2)}`, opts);
}

// A 270 degree gauge ring with its track.
function ring(cx, cy, r, ratio, color, { width = 10, track = C.track } = {}) {
  const start = -135;
  const span = 270;
  let out = arc(cx, cy, r, start, start + span, { stroke: track, strokeWidth: width });
  const v = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  if (v > 0.005) out += arc(cx, cy, r, start, start + span * v, { stroke: color, strokeWidth: width });
  return out;
}

// A horizontal bar with its track.
function bar(x, y, w, h, ratio, color, { track = C.track } = {}) {
  const v = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  let out = rect(x, y, w, h, { fill: track, rx: h / 2 });
  if (v > 0.005) out += rect(x, y, Math.max(h, w * v), h, { fill: color, rx: h / 2 });
  return out;
}

// A bar of `n` segments, lit up to `ratio`.
function segments(x, y, w, h, n, ratio, color, { gap = 3, track = C.track } = {}) {
  const v = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  const lit = Math.round(v * n);
  const sw = (w - gap * (n - 1)) / n;
  let out = '';
  for (let i = 0; i < n; i++) {
    out += rect(x + i * (sw + gap), y, sw, h, { fill: i < lit ? color : track, rx: 2 });
  }
  return out;
}

// Colours go out as rgb(): VSD Craft URL-decodes the image it gets, so a stray '#' is the
// one character that could cut a picture short. rgb() can't be misread.
// Only attribute values: a name on a key such as "Squad #ABC123" stays as it is.
const toRgb = (svgText) =>
  svgText.replace(/="#([0-9a-fA-F]{6})"/g, (_, hex) => {
    const n = parseInt(hex, 16);
    return `="rgb(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255})"`;
  });

// The full key: background, panel, optional coloured border, then the body.
function key(body, { width = 144, height = 144, border = C.edge, borderWidth = 2, panel = C.panel } = {}) {
  const size = (n) => (Number.isFinite(n) && n >= 16 && n <= 1024 ? Math.round(n) : 144);
  const w = size(width);
  const h = size(height);
  return toRgb(
    `<svg xmlns="http://www.w3.org/2000/svg" version="1.2" baseProfile="tiny" width="${w}" height="${h}" viewBox="0 0 144 144">` +
      rect(0, 0, 144, 144, { fill: C.bg }) +
      rect(4, 4, 136, 136, { fill: panel, stroke: border, strokeWidth: borderWidth, rx: 16 }) +
      body +
      `</svg>`,
  );
}

module.exports = { C, FONT, esc, text, fitText, fitSize, textWidth, wrap, rect, circle, line, path, arc, ring, bar, segments, key, polar, toRgb };
