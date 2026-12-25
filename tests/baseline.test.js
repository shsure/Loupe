import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { BaselineError, compare, readBaseline, toBaseline } from '../scanner/baseline.js';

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
const result = (findings, changes = {}) => ({
  findings,
  errors: [],
  pages: [{ page, width: 390 }],
  excepted: 0,
  ...changes,
});
const counts = ({ added, known, fixed }) => [added.length, known.length, fixed.length];

test('new failure is added, unchanged backlog is known, removed failure is fixed', () => {
  const baseline = toBaseline(result([finding(), finding({ element: '#old' })]));
  const comparison = compare(result([finding(), finding({ element: '#new' })]), baseline);
  assert.deepEqual(counts(comparison), [1, 1, 1]);
  assert.equal(comparison.added[0].element, '#new');
  assert.equal(comparison.known[0].element, '#card');
  assert.equal(comparison.fixed[0].element, '#old');
});

test('needs-person findings are not part of the comparison', () => {
  const uncertain = result([finding({ status: 'needs-person' })]);
  assert.deepEqual(toBaseline(uncertain).entries, []);
  assert.deepEqual(counts(compare(uncertain, toBaseline(result([])))), [0, 0, 0]);
});

test('same page on another host or port still matches', () => {
  const other = 'https://preview-42.example.com/checkout';
  const current = result([finding({ page: other })], { pages: [{ page: other, width: 390 }] });
  assert.deepEqual(counts(compare(current, toBaseline(result([finding()])))), [0, 1, 0]);
});

test('generated ids such as :r1: and radix-12 do not create new failures', () => {
  const baseline = toBaseline(
    result([finding({ element: '#radix-12' }), finding({ element: '#\\:r1\\: > input' })]),
  );
  const current = result([
    finding({ element: '#radix-7' }),
    finding({ element: '#\\:r3a\\: > input' }),
  ]);
  assert.deepEqual(counts(compare(current, baseline)), [0, 2, 0]);
});

test('digits outside ids still tell elements apart', () => {
  const baseline = toBaseline(result([finding({ element: 'li:nth-child(1) > input' })]));
  const current = result([finding({ element: 'li:nth-child(2) > input' })]);
  assert.deepEqual(counts(compare(current, baseline)), [1, 0, 1]);
});

test('a second identical failure on the page counts as added', () => {
  const baseline = toBaseline(result([finding({ element: '#row-1' })]));
  const current = result([finding({ element: '#row-1' }), finding({ element: '#row-2' })]);
  assert.deepEqual(counts(compare(current, baseline)), [1, 1, 0]);
});

test('a page that was not scanned is never reported as fixed', () => {
  const baseline = toBaseline(
    result([finding(), finding({ width: 1440 }), finding({ page: 'http://localhost:3000/other' })]),
  );
  const nothingLoaded = result([], { pages: [], errors: [{ page, width: 390, message: 'x' }] });
  assert.deepEqual(counts(compare(nothingLoaded, baseline)), [0, 0, 0]);
  assert.deepEqual(counts(compare(result([]), baseline)), [0, 0, 1]);
});

test('no baseline: every failure is added', () => {
  assert.deepEqual(counts(compare(result([finding()]), null)), [1, 0, 0]);
});

test('baseline entries are sorted, counted and hold no host', () => {
  const baseline = toBaseline(
    result([
      finding({ element: '#row-2' }),
      finding({ element: '#row-1' }),
      finding({ rule: 'image-alt', element: 'img' }),
    ]),
  );
  assert.deepEqual(baseline, {
    version: 1,
    entries: [
      { rule: 'image-alt', path: '/checkout', width: 390, element: 'img', count: 1 },
      { rule: 'label', path: '/checkout', width: 390, element: '#row-#', count: 2 },
    ],
  });
});

test('reading a baseline: missing is null, damaged throws', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'loupe-baseline-'));
  t.after(() => rm(dir, { recursive: true }));
  const path = join(dir, 'baseline.json');
  assert.equal(await readBaseline(path), null);

  await writeFile(path, JSON.stringify(toBaseline(result([finding()]))));
  assert.equal((await readBaseline(path)).entries.length, 1);

  const damaged = ['{', 'null', '{"version":2,"entries":[]}', '{"version":1,"entries":[{}]}'];
  for (const text of damaged) {
    await writeFile(path, text);
    await assert.rejects(readBaseline(path), BaselineError, text);
  }
  assert.ok(await readFile(path, 'utf8'));
});

test('a page that redirected somewhere else is never reported as fixed', () => {
  const baseline = toBaseline(result([finding()]));
  const redirectedTo = 'http://localhost:3000/login';
  const current = result([], { pages: [{ page, width: 390, redirectedTo }] });
  assert.deepEqual(counts(compare(current, baseline)), [0, 0, 0]);
  const slash = result([], { pages: [{ page, width: 390, redirectedTo: `${page}/` }] });
  assert.deepEqual(counts(compare(slash, baseline)), [0, 0, 1]);
});

test('random ids and numbered names do not create new failures', () => {
  const pairs = [
    ['#f-zm4nb9', '#f-q81xk2'],
    ['#zmnb94 > input', '#ktqw07 > input'],
    ['input[name="n-2"]', 'input[name="n-31"]'],
    ['#\\:r1\\:', '#\\:r2f\\:'],
  ];
  for (const [before, after] of pairs) {
    const baseline = toBaseline(result([finding({ element: before })]));
    const current = result([finding({ element: after })]);
    assert.deepEqual(counts(compare(current, baseline)), [0, 1, 0], before);
  }
});
