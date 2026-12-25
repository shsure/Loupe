import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';

const root = join(import.meta.dirname, '..');

// Returns the text of every run script, single line or block.
function runScripts(text) {
  const lines = text.split('\n');
  return lines.flatMap((line, index) => {
    const match = /^(\s*)(?:- )?run: (.*)$/.exec(line);
    if (!match) return [];
    if (!/^[|>]/.test(match[2])) return [match[2]];
    const rest = lines.slice(index + 1);
    const end = rest.findIndex((next) => next.trim() && next.search(/\S/) <= match[1].length);
    return [rest.slice(0, end === -1 ? undefined : end).join('\n')];
  });
}

test('action.yml passes inputs through env, never inside a run script', async () => {
  const action = await readFile(join(root, 'action.yml'), 'utf8');
  const scripts = runScripts(action);
  assert.ok(scripts.length >= 2);
  for (const script of scripts) {
    assert.doesNotMatch(script, /\$\{\{/);
  }
  assert.match(action, /using: composite/);
  assert.match(action, /npm ci --omit=dev/);
  assert.doesNotMatch(action, /secrets\.|github\.token/);
});

test('every action used is pinned to a full commit', async () => {
  const workflow = await readFile(join(root, '.github', 'workflows', 'ci.yml'), 'utf8');
  const action = await readFile(join(root, 'action.yml'), 'utf8');
  const references = [...(workflow + action).matchAll(/uses: (\S+)/g)];
  assert.equal(references.length, 2);
  for (const [, reference] of references) {
    assert.match(reference, /@[0-9a-f]{40}$/);
  }
});
