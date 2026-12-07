'use strict';
// Every page script of the app must at least parse: one syntax error leaves a window empty (relay panel, 2026-12-07).
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const dirs = ['renderer', 'preload'].map((d) => path.join(__dirname, '..', '..', 'src', d));

for (const dir of dirs) {
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.js'))) {
    test(`${path.basename(dir)}/${f} parses`, () => {
      assert.doesNotThrow(() => execFileSync(process.execPath, ['--check', path.join(dir, f)], { stdio: 'pipe' }));
    });
  }
}

test('local pages use no inline style (blocked by their CSP)', () => {
  const dir = dirs[0];
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.html'))) {
    assert.ok(!/\sstyle="/.test(fs.readFileSync(path.join(dir, f), 'utf8')), `${f} has style=""`);
  }
});
