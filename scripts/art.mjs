// The plugin's own artwork, drawn as plain SVG Tiny shapes (no CIG art, icons or fonts).
// plugin.svg and category.svg carry the Wizardly Gaming hat; the action icons are simple
// white line glyphs for VSD Craft's action list.

const rgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255})`;
};
const doc = (size, body, view = size) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" version="1.2" baseProfile="tiny" width="${size}" height="${size}" viewBox="0 0 ${view} ${view}">${body}</svg>\n`;

// Five-point star centred on (cx, cy).
function star(cx, cy, outer, inner, fill) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? inner : outer;
    const a = (Math.PI / 5) * i - Math.PI / 2;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
  }
  return `<polygon points="${pts.join(' ')}" fill="${fill}"/>`;
}

// A 270 degree gauge arc, 0 degrees at the top, clockwise.
function arc(cx, cy, r, from, to, stroke, width) {
  const p = (deg) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return [(cx + r * Math.cos(rad)).toFixed(1), (cy + r * Math.sin(rad)).toFixed(1)];
  };
  const [x1, y1] = p(from);
  const [x2, y2] = p(to);
  const large = to - from > 180 ? 1 : 0;
  return `<path d="M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round"/>`;
}

// The wizard hat, drawn in a 128 box.
function hat({ cone, brim, band, starFill }) {
  return (
    `<path d="M 38 90 C 46 74 52 54 60 40 C 66 30 76 22 90 18 C 82 30 78 42 78 56 C 78 68 82 80 90 90 Z" fill="${cone}"/>` +
    `<path d="M 40 84 L 88 84 L 90 92 L 38 92 Z" fill="${band}"/>` +
    `<ellipse cx="64" cy="95" rx="44" ry="9" fill="${brim}"/>` +
    star(64, 64, 9, 4, starFill)
  );
}

export function pluginIcon() {
  return doc(
    128,
    `<rect x="2" y="2" width="124" height="124" rx="26" ry="26" fill="${rgb('#0a1219')}" stroke="${rgb('#38c8ff')}" stroke-width="3"/>` +
      arc(64, 66, 50, -135, 135, rgb('#16222d'), 7) +
      arc(64, 66, 50, -135, 60, rgb('#35e07c'), 7) +
      hat({ cone: rgb('#b37cff'), brim: rgb('#7d4fd0'), band: rgb('#38c8ff'), starFill: rgb('#ffd25a') }),
  );
}

export function categoryIcon() {
  return doc(48, hat({ cone: 'white', brim: 'white', band: rgb('#9aa8b6'), starFill: rgb('#0a1219') }), 128);
}

// Action list glyphs: white lines on transparent, in a 40 box.
const W = 'white';
const S = (d, width = 3) => `<path d="${d}" fill="none" stroke="${W}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;

const GLYPHS = {
  // Two chevrons and a reserve bar.
  boost: S('M 7 9 L 16 17 L 7 25') + S('M 17 9 L 26 17 L 17 25') + `<rect x="7" y="30" width="26" height="4" rx="2" ry="2" fill="${W}"/>`,
  // A shield, half full.
  status: S('M 20 5 L 33 10 C 33 22 28 30 20 35 C 12 30 7 22 7 10 Z') + `<path d="M 9.5 20 L 30.5 20 C 29 26 25 31 20 33.5 C 15 31 11 26 9.5 20 Z" fill="${W}"/>`,
  // A switch, on.
  toggle: `<rect x="5" y="12" width="30" height="16" rx="8" ry="8" fill="none" stroke="${W}" stroke-width="3"/><circle cx="27" cy="20" r="5" fill="${W}"/>`,
  // A target ring with a streak through it.
  quantum: `<circle cx="24" cy="20" r="9" fill="none" stroke="${W}" stroke-width="3"/><circle cx="24" cy="20" r="3" fill="${W}"/>` + S('M 4 20 L 12 20') + S('M 6 13 L 12 15') + S('M 6 27 L 12 25'),
  // A rotary selector.
  mode: `<circle cx="20" cy="22" r="11" fill="none" stroke="${W}" stroke-width="3"/>` + S('M 20 22 L 27 15') + S('M 6 9 L 9 12') + S('M 34 9 L 31 12') + S('M 20 4 L 20 7'),
  // Six warning lamps, one lit.
  warnings:
    [0, 1, 2]
      .flatMap((c) => [0, 1].map((r) => [5 + c * 11, 9 + r * 12]))
      .map(([x, y], i) => `<rect x="${x}" y="${y}" width="8" height="8" rx="2" ry="2" fill="${i === 2 ? W : 'none'}" stroke="${W}" stroke-width="2"/>`)
      .join(''),
  // A gauge with its needle.
  readout: S('M 6 28 A 14 14 0 1 1 34 28') + S('M 20 28 L 28 18') + `<circle cx="20" cy="28" r="3" fill="${W}"/>`,
  // A push button.
  button: `<circle cx="20" cy="20" r="14" fill="none" stroke="${W}" stroke-width="3"/><circle cx="20" cy="20" r="7" fill="${W}"/>`,
  // A signal dot with its waves.
  link: `<circle cx="11" cy="29" r="3.5" fill="${W}"/>` + S('M 11 19 A 10 10 0 0 1 21 29') + S('M 11 11 A 18 18 0 0 1 29 29'),
};

export function actionIcon(id) {
  if (!GLYPHS[id]) throw new Error(`no glyph for ${id}`);
  return doc(40, GLYPHS[id]);
}

export const ACTION_IDS = Object.keys(GLYPHS);
