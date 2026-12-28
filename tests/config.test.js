import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ConfigError, isExcepted, loadConfig } from '../scanner/config.js';

async function withSettings(t, settings) {
  const dir = await mkdtemp(join(tmpdir(), 'loupe-config-'));
  t.after(() => rm(dir, { recursive: true }));
  if (settings !== undefined) {
    const text = typeof settings === 'string' ? settings : JSON.stringify(settings);
    await writeFile(join(dir, '.loupe.json'), text);
  }
  return dir;
}

const rejectsWith = (dir, pattern) =>
  assert.rejects(loadConfig(dir), (error) => {
    assert.ok(error instanceof ConfigError, `expected ConfigError, got ${error}`);
    assert.match(error.message, pattern);
    return true;
  });

test('missing file returns defaults', async (t) => {
  assert.deepEqual(await loadConfig(await withSettings(t)), {
    gate: 'warn',
    widths: [390, 1024, 1440],
    urls: [],
    baseline: '.loupe-baseline.json',
    exceptions: [],
  });
});

test('settings in the file replace the defaults', async (t) => {
  const dir = await withSettings(t, { gate: 'block', urls: ['http://localhost:3000'] });
  const config = await loadConfig(dir);
  assert.equal(config.gate, 'block');
  assert.deepEqual(config.urls, ['http://localhost:3000']);
  assert.deepEqual(config.widths, [390, 1024, 1440]);
});

test('invalid JSON throws ConfigError naming the file', async (t) => {
  await rejectsWith(await withSettings(t, '{ "gate": '), /\.loupe\.json/);
});

test('a settings file that is not an object throws', async (t) => {
  await rejectsWith(await withSettings(t, 'null'), /object/);
});

test('exception without a reason throws', async (t) => {
  const exceptions = [{ rule: 'image-alt', path: 'src/**' }];
  await rejectsWith(await withSettings(t, { exceptions }), /reason/);
  const blank = [{ rule: 'image-alt', path: 'src/**', reason: ' ' }];
  await rejectsWith(await withSettings(t, { exceptions: blank }), /reason/);
});

test('unknown gate mode throws', async (t) => {
  await rejectsWith(await withSettings(t, { gate: 'strict' }), /gate/);
});

test('unknown key throws', async (t) => {
  await rejectsWith(await withSettings(t, { width: [390] }), /"width"/);
});

test('widths, urls and baseline of the wrong type throw', async (t) => {
  await rejectsWith(await withSettings(t, { widths: [] }), /widths/);
  await rejectsWith(await withSettings(t, { widths: ['390'] }), /widths/);
  await rejectsWith(await withSettings(t, { urls: ['file:///etc/passwd'] }), /urls/);
  await rejectsWith(await withSettings(t, { baseline: 3 }), /baseline/);
});

test('src/legacy/** matches src/legacy/a/b.jsx but not src/legacy2/a.jsx', () => {
  const exceptions = [{ rule: 'image-alt', path: 'src/legacy/**', reason: 'going away' }];
  assert.equal(isExcepted('image-alt', 'src/legacy/a/b.jsx', exceptions), true);
  assert.equal(isExcepted('image-alt', 'src/legacy2/a.jsx', exceptions), false);
  assert.equal(isExcepted('label', 'src/legacy/a/b.jsx', exceptions), false);
});

test('* stays inside one folder and dots are literal', () => {
  const exceptions = [{ rule: 'label', path: '/docs/*.html', reason: 'generated' }];
  assert.equal(isExcepted('label', '/docs/a.html', exceptions), true);
  assert.equal(isExcepted('label', '/docs/a/b.html', exceptions), false);
  assert.equal(isExcepted('label', '/docs/axhtml', exceptions), false);
});
