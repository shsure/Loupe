import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { ChromeMissingError, scan } from '../scanner/scan.js';
import { startSite } from './helpers/site.js';

const cliPath = join(import.meta.dirname, '..', 'scanner', 'cli.js');
let site;

before(async () => {
  site = await startSite({
    '/broken.html': (request, response) =>
      response.writeHead(500, { 'content-type': 'text/html' }).end('<h1>Oops</h1>'),
    '/to-file': (request, response) =>
      response.writeHead(302, { location: 'file:///etc/hostname' }).end(),
    '/to-good': (request, response) =>
      response.writeHead(302, { location: '/good.html' }).end(),
    '/hangs': () => {},
    '/strict-policy': (request, response) =>
      response
        .writeHead(200, {
          'content-type': 'text/html',
          'content-security-policy': "default-src 'none'",
        })
        .end('<html lang="en"><title>Policy</title><img src="/a.png" width="9" height="9">'),
    '/busy-loop': (request, response) =>
      response
        .writeHead(200, { 'content-type': 'text/html' })
        .end('<title>Busy</title><script>onload = () => setTimeout(() => { for (;;); }, 0)</script>'),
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

const failures = (result) => result.findings.filter((finding) => finding.status === 'fail');
const closedPort = 'http://127.0.0.1:1/';

test('bad page reports image-alt, label and color-contrast with WCAG numbers', async () => {
  const url = `${site.origin}/bad.html`;
  const result = await scan({ urls: [url], widths: [390] });
  const byRule = Object.fromEntries(failures(result).map((finding) => [finding.rule, finding]));

  assert.deepEqual(result.errors, []);
  assert.deepEqual(byRule['image-alt'].wcag, ['1.1.1']);
  assert.deepEqual(byRule.label.wcag, ['4.1.2']);
  assert.deepEqual(byRule['color-contrast'].wcag, ['1.4.3']);
  assert.equal(byRule.label.element, '#card');
  assert.equal(byRule.label.page, url);
  assert.equal(byRule.label.width, 390);
  assert.equal(byRule.label.impact, 'critical');
  assert.ok(byRule.label.message.length > 0);
});

test('good page has no failures', async () => {
  const result = await scan({ urls: [`${site.origin}/good.html`], widths: [390, 1440] });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(failures(result), []);
  assert.deepEqual(result.pages.map((page) => page.width), [390, 1440]);
});

test('narrow-only page fails at 390 and not at 1440', async () => {
  const result = await scan({ urls: [`${site.origin}/narrow-only.html`], widths: [390, 1440] });
  assert.deepEqual(
    failures(result).map(({ rule, width }) => [rule, width]),
    [['image-alt', 390]],
  );
});

test('axe incomplete results become needs-person', async () => {
  const result = await scan({ urls: [`${site.origin}/bad.html`], widths: [390] });
  const uncertain = result.findings.filter((finding) => finding.status === 'needs-person');
  assert.ok(uncertain.some(({ rule, element }) => rule === 'color-contrast' && element === '.banner'));
});

test('exceptions are left out of the findings but counted', async () => {
  const exceptions = [{ rule: 'label', path: '/bad.html', reason: 'known' }];
  const result = await scan({ urls: [`${site.origin}/bad.html`], widths: [390], exceptions });
  assert.equal(failures(result).some(({ rule }) => rule === 'label'), false);
  assert.ok(failures(result).some(({ rule }) => rule === 'image-alt'));
  assert.equal(result.excepted, 1);
});

test('a page with a strict content policy is still scanned', async () => {
  const result = await scan({ urls: [`${site.origin}/strict-policy`], widths: [390] });
  assert.deepEqual(result.errors, []);
  assert.ok(failures(result).some(({ rule }) => rule === 'image-alt'));
});

test('unreachable page is an error naming the URL, and the exit code is 2', async () => {
  const result = await scan({ urls: [closedPort], widths: [390] });
  assert.deepEqual(result.pages, []);
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].page, closedPort);
  assert.match(result.errors[0].message, /127\.0\.0\.1:1/);

  const run = await runCli(['--url', closedPort]);
  assert.equal(run.code, 2);
  assert.match(run.stdout, /127\.0\.0\.1:1/);
});

test('one page that fails to load does not stop the others', async () => {
  const urls = [closedPort, `${site.origin}/good.html`];
  const result = await scan({ urls, widths: [390] });
  assert.equal(result.errors.length, 1);
  assert.equal(result.pages.length, 1);
});

test('HTTP 404 and 500 pages are errors, not clean scans', async () => {
  const urls = [`${site.origin}/missing.html`, `${site.origin}/broken.html`];
  const result = await scan({ urls, widths: [390] });
  assert.deepEqual(result.pages, []);
  assert.match(result.errors[0].message, /404/);
  assert.match(result.errors[1].message, /500/);
});

test('a redirect to another page is recorded', async () => {
  const result = await scan({ urls: [`${site.origin}/to-good`], widths: [390] });
  assert.equal(result.pages[0].redirectedTo, `${site.origin}/good.html`);
});

test('never-idle page finishes within the timeout', async () => {
  const result = await scan({
    urls: [`${site.origin}/never-idle.html`],
    widths: [390],
    timeoutMs: 10000,
  });
  assert.deepEqual(result.errors, []);
  assert.equal(result.pages.length, 1);
});

test('a page that never answers or never yields is an error after the timeout', async () => {
  const started = Date.now();
  const urls = [`${site.origin}/hangs`, `${site.origin}/busy-loop`];
  const result = await scan({ urls, widths: [390], timeoutMs: 2000 });
  assert.equal(result.errors.length, 2);
  assert.ok(Date.now() - started < 15000);
});

test('file: and javascript: addresses are refused, including through a redirect', async () => {
  const urls = ['file:///etc/hostname', 'javascript:alert(1)', 'nonsense', `${site.origin}/to-file`];
  const result = await scan({ urls, widths: [390] });
  assert.deepEqual(result.pages, []);
  assert.deepEqual(result.errors.map((error) => error.page), urls);
  for (const error of result.errors.slice(0, 3)) {
    assert.match(error.message, /http/);
  }
});

test('missing Chrome throws ChromeMissingError and downloads nothing', async (t) => {
  const downloads = await mkdtemp(join(tmpdir(), 'loupe-chrome-'));
  const previous = process.env.LOUPE_CHROME_PATH;
  t.after(async () => {
    if (previous === undefined) delete process.env.LOUPE_CHROME_PATH;
    else process.env.LOUPE_CHROME_PATH = previous;
    await rm(downloads, { recursive: true });
  });
  process.env.LOUPE_CHROME_PATH = join(downloads, 'no-chrome-here');
  await assert.rejects(
    scan({ urls: [`${site.origin}/good.html`], widths: [390] }),
    ChromeMissingError,
  );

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
