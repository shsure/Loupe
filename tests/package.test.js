import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { lstat, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';

const root = join(import.meta.dirname, '..');
const readJson = async (path) => JSON.parse(await readFile(join(root, path), 'utf8'));

test('manifest, marketplace and package agree on name and version', async () => {
  const manifest = await readJson('.claude-plugin/plugin.json');
  const marketplace = await readJson('.claude-plugin/marketplace.json');
  const packageFile = await readJson('package.json');
  const [entry] = marketplace.plugins;

  assert.equal(marketplace.plugins.length, 1);
  assert.equal(entry.source, './');
  assert.deepEqual(
    [manifest.name, marketplace.name, entry.name, packageFile.name],
    ['loupe', 'loupe', 'loupe', 'loupe'],
  );
  assert.equal(manifest.version, '0.1.0');
  assert.equal(packageFile.version, manifest.version);
  assert.equal(entry.version ?? manifest.version, manifest.version);
});

test('dependencies are exactly the five pinned versions', async () => {
  const packageFile = await readJson('package.json');
  assert.deepEqual(packageFile.dependencies, {
    '@babel/parser': '8.1.9',
    '@modelcontextprotocol/sdk': '1.32.3',
    'axe-core': '4.14.1',
    parse5: '8.1.1',
    'playwright-core': '1.66.1',
  });
  assert.equal(packageFile.devDependencies, undefined);
});

test('no tracked file is over 256 KiB or a symlink', async () => {
  const listing = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: root, encoding: 'utf8' },
  );
  const files = listing.split('\0').filter(Boolean);
  assert.ok(files.length > 0);
  for (const file of files) {
    const stats = await lstat(join(root, file));
    assert.ok(!stats.isSymbolicLink(), `${file} is a symlink`);
    assert.ok(stats.size <= 256 * 1024, `${file} is over 256 KiB`);
  }
});
