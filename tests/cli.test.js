import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { startSite } from './helpers/site.js';

const cliPath = join(import.meta.dirname, '..', 'scanner', 'cli.js');
let site;
let changingBody = '';

before(async () => {
  site = await startSite({
    '/account': (request, response) => response.writeHead(302, { location: '/good.html' }).end(),
    '/changing.html': (request, response) =>
      response
        .writeHead(200, { 'content-type': 'text/html' })
        .end(`<!doctype html><html lang="en"><title>Page</title><main>${changingBody}</main></html>`),
  });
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

test('--update-baseline accepts the backlog, and later runs fail only on new failures', async (t) => {
  const project = await mkdtemp(join(tmpdir(), 'loupe-backlog-'));
  t.after(() => rm(project, { recursive: true }));
  const settings = { urls: [`${site.origin}/changing.html`], widths: [390] };
  await writeFile(join(project, '.loupe.json'), JSON.stringify(settings));
  const summary = join(project, 'summary.md');
  const run = (...args) => runCli(['--project', project, ...args]);
  const image = (id) => `<img id="${id}" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="40" height="40">`;

  changingBody = image('first');
  assert.equal((await run()).code, 1);
  const updated = await run('--update-baseline');
  assert.equal(updated.code, 0, updated.stderr);
  assert.match(updated.stdout, /\.loupe-baseline\.json/);

  const unchanged = await run('--summary', summary);
  assert.equal(unchanged.code, 0);
  assert.match(await readFile(summary, 'utf8'), /Known failures \(1\)/);

  changingBody = image('first') + image('second');
  const added = await run();
  assert.equal(added.code, 1);
  assert.match(added.stdout, /New failures \(1\)/);
  assert.match(added.stdout, /#second/);

  changingBody = '<p>Fixed</p>';
  const fixed = await run();
  assert.equal(fixed.code, 0);
  assert.match(fixed.stdout, /Fixed since the baseline \(1\)/);

  await writeFile(join(project, '.loupe-baseline.json'), '{');
  const damaged = await run();
  assert.equal(damaged.code, 2);
  assert.match(damaged.stderr, /\.loupe-baseline\.json/);
});

test('--update-baseline refuses to write when the scan had errors', async (t) => {
  const project = await mkdtemp(join(tmpdir(), 'loupe-refuse-'));
  t.after(() => rm(project, { recursive: true }));
  const run = await runCli(['--project', project, '--url', 'http://127.0.0.1:1/', '--update-baseline']);
  assert.equal(run.code, 2);
  assert.match(run.stderr, /baseline was not updated/);
  assert.deepEqual(await readdir(project), []);
});

test('--summary adds to the file, and is written even when a page fails to load', async (t) => {
  const project = await mkdtemp(join(tmpdir(), 'loupe-summary-'));
  t.after(() => rm(project, { recursive: true }));
  const summary = join(project, 'summary.md');
  await writeFile(summary, 'Earlier step\n');
  await runCli(['--project', project, '--url', 'http://127.0.0.1:1/', '--summary', summary]);
  const text = await readFile(summary, 'utf8');
  assert.match(text, /^Earlier step/);
  assert.match(text, /Not checked/);
});

test('a redirect to another page exits 2, because the page asked for was not checked', async (t) => {
  const project = await mkdtemp(join(tmpdir(), 'loupe-redirect-'));
  t.after(() => rm(project, { recursive: true }));
  const run = await runCli(['--project', project, '--url', `${site.origin}/account`]);
  assert.equal(run.code, 2);
  assert.doesNotMatch(run.stdout, /No (new )?failures/);
  const update = await runCli(['--project', project, '--url', `${site.origin}/account`, '--update-baseline']);
  assert.equal(update.code, 2);
  assert.deepEqual(await readdir(project), []);
});

test('a project folder that does not exist exits 2', async () => {
  const run = await runCli(['--project', '/no/such/folder', '--url', `${site.origin}/good.html`]);
  assert.equal(run.code, 2);
  assert.match(run.stderr, /no\/such\/folder/);
});
