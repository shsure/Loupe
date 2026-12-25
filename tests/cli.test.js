import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { startSite } from './helpers/site.js';

const cliPath = join(import.meta.dirname, '..', 'scanner', 'cli.js');
let site;

before(async () => {
  site = await startSite();
});
after(() => site.close());

const runCli = (args, env = {}) =>
  new Promise((resolve) => {
    execFile(
      process.execPath,
      [cliPath, ...args],
      { env: { ...process.env, ...env } },
      (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr }),
    );
  });

test('unreachable page exits 2 and names the URL', async () => {
  const run = await runCli(['--url', 'http://127.0.0.1:1/']);
  assert.equal(run.code, 2);
  assert.match(run.stdout, /127\.0\.0\.1:1/);
});

test('missing Chrome exits 2 and downloads nothing', async (t) => {
  const downloads = await mkdtemp(join(tmpdir(), 'loupe-chrome-'));
  t.after(() => rm(downloads, { recursive: true }));
  const env = {
    LOUPE_CHROME_PATH: join(downloads, 'no-chrome-here'),
    PLAYWRIGHT_BROWSERS_PATH: downloads,
  };
  const run = await runCli(['--url', `${site.origin}/good.html`], env);
  assert.equal(run.code, 2);
  assert.match(run.stderr, /Chrome/);
  assert.deepEqual(await readdir(downloads), []);
});

test('command exits 0 when clean and 1 on failures', async () => {
  const good = await runCli(['--url', `${site.origin}/good.html`]);
  assert.equal(good.code, 0, good.stderr);
  const bad = await runCli(['--url', `${site.origin}/bad.html`]);
  assert.equal(bad.code, 1, bad.stderr);
  assert.match(bad.stdout, /image-alt/);
});

test('command uses the project settings, and exits 2 when they are broken or give no URL', async (t) => {
  const project = await mkdtemp(join(tmpdir(), 'loupe-project-'));
  t.after(() => rm(project, { recursive: true }));

  const noUrl = await runCli(['--project', project]);
  assert.equal(noUrl.code, 2);
  assert.match(noUrl.stderr, /--url/);

  const settings = { urls: [`${site.origin}/narrow-only.html`], widths: [1440] };
  await writeFile(join(project, '.loupe.json'), JSON.stringify(settings));
  assert.equal((await runCli(['--project', project])).code, 0);

  await writeFile(join(project, '.loupe.json'), '{');
  const broken = await runCli(['--project', project]);
  assert.equal(broken.code, 2);
  assert.match(broken.stderr, /\.loupe\.json/);

  assert.equal((await runCli(['--nonsense'])).code, 2);
});
