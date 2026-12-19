'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const log = require('../../src/log');
const { parseArgs, svgDataUrl } = require('../../src/host');

test('secrets are scrubbed from log lines', () => {
  log.addSecret('hunter2-pass');
  assert.equal(log.scrub('auth Bearer hunter2-pass failed'), 'auth Bearer *** failed');
});

test('launch arguments are read by flag', () => {
  const a = parseArgs(['node', 'index.js', '-port', '28196', '-pluginUUID', 'abc', '-registerEvent', 'registerPlugin', '-info', '{"application":{"language":"en"}}']);
  assert.equal(a.port, '28196');
  assert.equal(a.uuid, 'abc');
  assert.equal(a.registerEvent, 'registerPlugin');
  assert.equal(a.info.application.language, 'en');
});

test('key pictures are URL-encoded so the app decodes them once', () => {
  const url = svgDataUrl('<svg fill="rgb(1,2,3)"># %</svg>');
  assert.ok(url.startsWith('data:image/svg+xml;charset=utf8,'));
  assert.ok(!url.slice(32).includes('#'));
  assert.equal(decodeURIComponent(url.slice(32)), '<svg fill="rgb(1,2,3)"># %</svg>');
});
