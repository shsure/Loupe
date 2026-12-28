import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';

const root = join(import.meta.dirname, '..');
const read = (...path) => readFile(join(root, ...path), 'utf8');

const screenTenets = {
  'Error handling': ['3.3.1', '3.3.3', '3.3.4', '4.1.3'],
  Wayfinding: ['2.4.2', '2.4.3', '2.4.4', '2.4.5', '2.4.6', '2.4.11'],
  'Ease of first use': ['1.3.5', '3.3.2', '3.3.7'],
  'Base familiarity': ['3.2.1', '3.2.2', '4.1.2'],
  Consistency: ['3.2.3', '3.2.4', '3.2.6'],
  'Sensorial aesthetics': [
    '1.4.1', '1.4.3', '1.4.4', '1.4.10', '1.4.11', '1.4.12', '2.2.2', '2.3.1',
  ],
  'Task lifecycle': ['2.1.1', '2.1.2', '2.2.1', '2.5.7', '2.5.8'],
  'Security and privacy': ['3.3.8'],
};
const contextTenets = [
  'Positioning',
  'False promises',
  'Steepness of learning curve',
  'Value of prolonged use',
  'Depth of personalisation',
  'Unintended consequences',
  'Secret sauce',
];
const criteria = {
  A: [
    '1.1.1', '1.2.1', '1.2.2', '1.2.3', '1.3.1', '1.3.2', '1.3.3', '1.4.1', '1.4.2', '2.1.1',
    '2.1.2', '2.1.4', '2.2.1', '2.2.2', '2.3.1', '2.4.1', '2.4.2', '2.4.3', '2.4.4', '2.5.1',
    '2.5.2', '2.5.3', '2.5.4', '3.1.1', '3.2.1', '3.2.2', '3.2.6', '3.3.1', '3.3.2', '3.3.7',
    '4.1.2',
  ],
  AA: [
    '1.2.4', '1.2.5', '1.3.4', '1.3.5', '1.4.3', '1.4.4', '1.4.5', '1.4.10', '1.4.11', '1.4.12',
    '1.4.13', '2.4.5', '2.4.6', '2.4.7', '2.4.11', '2.5.7', '2.5.8', '3.1.2', '3.2.3', '3.2.4',
    '3.3.3', '3.3.4', '3.3.8', '4.1.3',
  ],
};

function parseTenet(file, text) {
  const [, header, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text) ?? [];
  assert.ok(header, `${file} has no front matter`);
  const fields = Object.fromEntries(
    header.split('\n').map((line) => {
      const separator = line.indexOf(':');
      return [line.slice(0, separator), line.slice(separator + 1).trim()];
    }),
  );
  const parts = body.split(/^## /m).slice(1);
  const sections = Object.fromEntries(
    parts.map((part) => [part.slice(0, part.indexOf('\n')).trim(), part.slice(part.indexOf('\n'))]),
  );
  const wcag = fields.wcag.replace(/[[\]"\s]/g, '').split(',').filter(Boolean);
  return { file, name: fields.name, group: fields.group, wcag, sections };
}

async function loadTenets() {
  const files = await readdir(join(root, 'reference', 'tenets'));
  return Promise.all(
    files.map(async (file) => parseTenet(file, await read('reference', 'tenets', file))),
  );
}

async function loadMap() {
  const rows = (await read('reference', 'wcag-map.md')).matchAll(
    /^\| (\d\.\d\.\d+) \| (A{1,2}) \| ([^|]+) \| ([^|]+) \|$/gm,
  );
  return [...rows].map(([, number, level, , tenet]) => ({ number, level, tenet: tenet.trim() }));
}

const namesIn = (tenets, group) =>
  tenets.filter((tenet) => tenet.group === group).map((tenet) => tenet.name).sort();

test('there are 15 tenets: 8 screen, 7 context', async () => {
  const tenets = await loadTenets();
  assert.equal(tenets.length, 15);
  assert.deepEqual(namesIn(tenets, 'screen'), Object.keys(screenTenets).sort());
  assert.deepEqual(namesIn(tenets, 'context'), [...contextTenets].sort());
});

test('every tenet has the four headings and at least one question', async () => {
  for (const { file, sections } of await loadTenets()) {
    assert.deepEqual(Object.keys(sections), ['Purpose', 'Questions', 'Evidence', 'Sources'], file);
    assert.match(sections.Questions, /^\| [^|]+\? \|/m, `${file} has no question`);
  }
});

test("screen tenets match the spec's WCAG table; context tenets have an empty list", async () => {
  for (const { name, group, wcag } of await loadTenets()) {
    assert.deepEqual(wcag, group === 'screen' ? screenTenets[name] : [], name);
  }
});

test('wcag-map lists every WCAG 2.2 A and AA criterion once', async () => {
  const map = await loadMap();
  assert.equal(map.length, 55);
  for (const level of ['A', 'AA']) {
    const listed = map.filter((row) => row.level === level).map((row) => row.number);
    assert.deepEqual(listed.sort(), [...criteria[level]].sort());
  }
});

test('wcag-map names the same tenets as the tenet files', async () => {
  for (const { number, tenet } of await loadMap()) {
    const owner = Object.keys(screenTenets).find((name) => screenTenets[name].includes(number));
    assert.equal(tenet, owner ?? 'Other', number);
  }
});

test('every source in a tenet file appears in CREDITS.md', async () => {
  const credits = await read('CREDITS.md');
  let count = 0;
  for (const { file, sections } of await loadTenets()) {
    for (const line of sections.Sources.split('\n').filter((text) => text.startsWith('- '))) {
      assert.ok(credits.includes(line), `${file}: ${line} is not in CREDITS.md`);
      count += 1;
    }
  }
  assert.equal(count, 36);
});

test('skills pre-approve only read-only tools', async () => {
  for (const skill of ['review', 'scan', 'setup']) {
    const [, tools] = /^allowed-tools: (.+)$/m.exec(await read('skills', skill, 'SKILL.md'));
    for (const tool of tools.split(',')) {
      assert.ok(['Read', 'Grep', 'Glob', 'LS'].includes(tool.trim()), `${skill}: ${tool}`);
    }
  }
});
