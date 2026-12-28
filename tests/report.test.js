import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown } from '../scanner/report.js';

const limits =
  'Automated checks find only part of all accessibility problems. This report is not a statement of legal compliance.';
const page = 'http://localhost:3000/checkout';
const finding = (changes = {}) => ({
  rule: 'label',
  status: 'fail',
  impact: 'critical',
  wcag: ['4.1.2'],
  message: 'Form elements must have labels',
  element: '#card',
  page,
  width: 390,
  ...changes,
});
const result = (changes = {}) => ({
  findings: [],
  errors: [],
  pages: [{ page, width: 390 }],
  excepted: 0,
  ...changes,
});

test('report lists failures before needs-person and always includes the limits sentence', () => {
  const report = toMarkdown(
    result({
      findings: [finding({ status: 'needs-person', rule: 'color-contrast' }), finding()],
    }),
  );
  assert.ok(report.indexOf('label') < report.indexOf('color-contrast'));
  assert.match(report, /4\.1\.2/);
  assert.ok(report.includes(limits));
  assert.ok(toMarkdown(result()).includes(limits));
  assert.ok(toMarkdown(result({ pages: [], errors: [{ page, width: 390, message: 'x' }] })).includes(limits));
});

test('a clean scan says no failures found', () => {
  assert.match(toMarkdown(result()), /no failures found/i);
});

test('a scan with errors never says no failures found', () => {
  const report = toMarkdown(result({ errors: [{ page, width: 1024, message: 'Timed out' }] }));
  assert.doesNotMatch(report, /no failures/i);
  assert.match(report, /Timed out/);
  assert.match(report, /not checked/i);
});

test('the same failure at several widths is one entry', () => {
  const report = toMarkdown(result({ findings: [finding(), finding({ width: 1024 })] }));
  assert.equal(report.match(/#card/g).length, 1);
  assert.match(report, /390, 1024 px/);
  assert.match(report, /Failures \(1\)/);
});

test('exceptions and redirects are stated', () => {
  const report = toMarkdown(
    result({
      excepted: 2,
      pages: [{ page, width: 390, redirectedTo: 'http://localhost:3000/login' }],
    }),
  );
  assert.match(report, /2 .*exception/);
  assert.match(report, /redirected to `http:\/\/localhost:3000\/login`/);
});

test('page text containing Markdown or HTML is escaped', () => {
  const report = toMarkdown(
    result({
      findings: [
        finding({
          element: 'a[title="`</code><script>x</script>\n# Heading"]',
          message: '<img src=x> [click](http://evil.example) **bold**',
        }),
      ],
    }),
  );
  assert.doesNotMatch(report, /^# Heading/m);
  assert.doesNotMatch(report, /<img/);
  assert.ok(report.includes('\\[click\\]'));
  assert.ok(report.includes('\\*\\*bold'));
  assert.ok(report.includes('``a[title="`</code><script>x</script> # Heading"]``'));
});

test('with a baseline, new failures come first and known ones are listed apart', () => {
  const [added, known] = [finding({ element: '#new' }), finding({ element: '#old' })];
  const fixed = [{ rule: 'image-alt', path: '/checkout', width: 390, element: 'img', count: 1 }];
  const report = toMarkdown(result({ findings: [known, added] }), {
    added: [added],
    known: [known],
    fixed,
  });
  assert.match(report, /New failures \(1\)/);
  assert.match(report, /Known failures \(1\)/);
  assert.match(report, /Fixed since the baseline \(1\)/);
  assert.ok(report.indexOf('#new') < report.indexOf('#old'));
  assert.doesNotMatch(report, /No failures found/);
});

test('with only known failures, the report says no new failures, not no failures', () => {
  const known = finding();
  const comparison = { added: [], known: [known], fixed: [] };
  const report = toMarkdown(result({ findings: [known] }), comparison);
  assert.match(report, /No new failures/);
  assert.doesNotMatch(report, /No failures found/);
});

test('a redirect to another page or an unchecked frame is listed as not checked', () => {
  const pages = [{ page, width: 390, redirectedTo: 'http://localhost:3000/login' }];
  const redirected = toMarkdown(result({ pages }));
  assert.match(redirected, /Not checked \(1\)/);
  assert.doesNotMatch(redirected, /No failures found/);

  const uncheckedFrames = [{ page, width: 390, frame: 'https://maps.example/embed' }];
  const framed = toMarkdown(result({ uncheckedFrames }));
  assert.match(framed, /Not checked \(1\)/);
  assert.match(framed, /maps\.example/);
  assert.doesNotMatch(framed, /No failures found/);
});

test('a page that was still changing is marked', () => {
  const report = toMarkdown(result({ pages: [{ page, width: 390, stillChanging: true }] }));
  assert.match(report, /still changing/);
});
