'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const f = require('../../src/format');

test('numbers format compactly', () => {
  assert.equal(f.compact(5800000, 2), '5.80M');
  assert.equal(f.compact(999, 2), '999');
  assert.equal(f.percent(0.826), '83%');
  assert.equal(f.percent(undefined), f.DASH);
  assert.equal(f.duration(65), '1:05');
  assert.equal(f.duration(3661), '1:01:01');
  assert.equal(f.distance(1500), '1.5 km');
  assert.equal(f.distance(1.2e9), '1.20 Gm');
});
