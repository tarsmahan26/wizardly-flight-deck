'use strict';
// Checks a key picture against what VSD Craft's SVG Tiny 1.2 renderer can draw.

const ALLOWED = new Set(['svg', 'g', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path', 'text', 'tspan']);
const BANNED_ATTRS = ['style', 'class', 'filter', 'mask', 'clip-path', 'paint-order', 'dominant-baseline', 'mix-blend-mode'];

function lint(svg) {
  const problems = [];
  if (!svg.startsWith('<svg ')) problems.push('does not start with <svg');
  if (!/baseProfile="tiny"/.test(svg)) problems.push('missing baseProfile="tiny"');
  if (/#[0-9a-fA-F]{3,8}\b/.test(svg.replace(/<text\b[^>]*>[^<]*<\/text>/g, ''))) problems.push('hex colour left in (use rgb())');
  if (/NaN|Infinity|undefined|null/.test(svg.replace(/<text\b[^>]*>[^<]*<\/text>/g, ''))) problems.push('NaN, Infinity, undefined or null in the markup');
  const stack = [];
  const tagRe = /<(\/?)([a-zA-Z][\w:-]*)([^>]*?)(\/?)>/g;
  let m;
  while ((m = tagRe.exec(svg))) {
    const [, closing, name, attrs, selfClosing] = m;
    if (!ALLOWED.has(name)) problems.push(`element <${name}> is not drawn by SVG Tiny`);
    for (const a of BANNED_ATTRS) if (new RegExp(`\\s${a}=`).test(attrs)) problems.push(`attribute ${a} on <${name}>`);
    if (closing) {
      const open = stack.pop();
      if (open !== name) problems.push(`</${name}> closes <${open}>`);
    } else if (!selfClosing) stack.push(name);
  }
  if (stack.length) problems.push(`unclosed: ${stack.join(',')}`);
  // Text content must not hold raw markup characters.
  for (const t of svg.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)) if (/[<>]/.test(t[1])) problems.push('raw < or > in text');
  return problems;
}

module.exports = { lint };
