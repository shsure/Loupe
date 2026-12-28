import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { scan } from '../scanner/scan.js';
import { startSite } from './helpers/site.js';

const sendPage = (body) => (request, response) =>
  response
    .writeHead(200, { 'content-type': 'text/html' })
    .end(`<!doctype html><html lang="en"><title>Page</title><body>${body}`);
let site;

before(async () => {
  site = await startSite({
    '/hangs': () => {},
    '/lazy-frame': sendPage('<div style="height:9000px"></div><iframe title="f" loading="lazy" src="/bad.html"></iframe>'),
    '/locked-frame': sendPage('<iframe title="f" sandbox srcdoc="<img src=x>"></iframe>'),
    '/late': sendPage(
      '<p id="state">Loading</p><script>fetch("/slow").then(() => { document.body.innerHTML = "<img src=x>"; })</script>',
    ),
    '/slow': (request, response) => setTimeout(() => response.end('ok'), 1500),
    '/stuck-image': sendPage('<input><img alt="x" src="/hangs">'),
    '/password': sendPage('<label>Password <input type="password" value="hunter2"></label>'),
  });
});
after(() => site.close());

const failures = (result) => result.findings.filter((finding) => finding.status === 'fail');
const closedPort = 'http://127.0.0.1:1/';

test('a lazy frame far down the page is scanned', async () => {
  const result = await scan({ urls: [`${site.origin}/lazy-frame`], widths: [390], timeoutMs: 10000 });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.uncheckedFrames, []);
  assert.ok(failures(result).some(({ element }) => element === 'iframe >>> #card'));
});

test('a frame that cannot be checked is reported', async () => {
  const result = await scan({ urls: [`${site.origin}/locked-frame`], widths: [390] });
  assert.equal(result.pages.length, 1);
  assert.deepEqual(result.uncheckedFrames.map(({ width }) => width), [390]);
});

test('content that arrives after a slow request is scanned', async () => {
  const result = await scan({ urls: [`${site.origin}/late`], widths: [390] });
  assert.ok(failures(result).some(({ rule }) => rule === 'image-alt'));
  assert.equal(result.pages[0].stillChanging, undefined);
});

test('a page that never settles is scanned and marked', async () => {
  const urls = [`${site.origin}/never-idle.html`, `${site.origin}/stuck-image`];
  const result = await scan({ urls, widths: [390] });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.pages.map((page) => page.stillChanging), [true, true]);
  assert.ok(failures(result).some(({ rule }) => rule === 'label'));
});

test('password values are not captured', async () => {
  const urls = [`${site.origin}/password`];
  const { pages } = await scan({ urls, widths: [390], capture: true });
  assert.match(pages[0].outline, /Password/);
  assert.doesNotMatch(pages[0].outline, /hunter2/);
});

test('a user name and password in an address are left out of the result', async () => {
  const withLogin = (origin) => origin.replace('://', '://user:secret@');
  const urls = [`${withLogin(site.origin)}/bad.html`, withLogin(closedPort)];
  const result = await scan({ urls, widths: [390] });
  assert.equal(result.pages[0].page, `${site.origin}/bad.html`);
  assert.equal(result.pages[0].redirectedTo, undefined);
  assert.equal(result.errors.length, 1);
  assert.doesNotMatch(JSON.stringify(result), /secret/);
});
