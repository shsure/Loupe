import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { ChromeMissingError, scan } from '../scanner/scan.js';
import { startSite } from './helpers/site.js';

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
    '/long': (request, response) =>
      response
        .writeHead(200, { 'content-type': 'text/html' })
        .end(`<title>Long</title>${'<p>A line of text</p>'.repeat(5000)}`),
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

test('unreachable page is an error naming the URL', async () => {
  const result = await scan({ urls: [closedPort], widths: [390] });
  assert.deepEqual(result.pages, []);
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].page, closedPort);
  assert.match(result.errors[0].message, /127\.0\.0\.1:1/);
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

test('missing Chrome throws ChromeMissingError', async (t) => {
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
});

test('captures are taken only on request, and show what is on the page', async () => {
  const urls = [`${site.origin}/bad.html`];
  const plain = await scan({ urls, widths: [390] });
  assert.equal(plain.pages[0].screenshot, undefined);
  assert.equal(plain.pages[0].outline, undefined);

  const { pages } = await scan({ urls, widths: [390], capture: true });
  assert.deepEqual([...pages[0].screenshot.subarray(0, 3)], [0xff, 0xd8, 0xff]);
  assert.match(pages[0].outline, /heading "Checkout"/);
  assert.match(pages[0].outline, /button "Pay"/);
});

test('captures of a very long page are cut and say so', async () => {
  const { pages } = await scan({ urls: [`${site.origin}/long`], widths: [390], capture: true });
  assert.equal(pages[0].captureCut, true);
  assert.ok(pages[0].outline.length <= 20000);
  assert.ok(pages[0].screenshot.length < 1024 * 1024);
});
