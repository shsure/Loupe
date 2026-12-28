import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const root = join(import.meta.dirname, '..');
const badImage = '<img src="b.png" />';
const component = (markup) => `export const View = () => (\n  <main>\n    ${markup}\n  </main>\n);\n`;

function runHook(input, project, script = join(root, 'hooks', 'gate.js')) {
  return new Promise((resolve) => {
    const env = { ...process.env, CLAUDE_PROJECT_DIR: project };
    const child = spawn(process.execPath, [script], { env });
    let stdout = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.on('close', (code) => resolve({ code, output: stdout ? JSON.parse(stdout) : null }));
    child.stdin.end(typeof input === 'string' ? input : JSON.stringify(input));
  });
}

async function setUp(t, { settings, files = {} } = {}) {
  const project = await mkdtemp(join(tmpdir(), 'loupe-gate-'));
  t.after(() => rm(project, { recursive: true }));
  if (settings) {
    const text = typeof settings === 'string' ? settings : JSON.stringify(settings);
    await writeFile(join(project, '.loupe.json'), text);
  }
  for (const [name, text] of Object.entries(files)) {
    await writeFile(join(project, name), text);
  }
  const write = (name, content) =>
    runHook({ tool_name: 'Write', tool_input: { file_path: join(project, name), content } }, project);
  const edit = (name, oldString, newString) =>
    runHook(
      {
        tool_name: 'Edit',
        tool_input: { file_path: join(project, name), old_string: oldString, new_string: newString },
      },
      project,
    );
  return { project, write, edit };
}

const silent = { code: 0, output: null };

test('existing failure left alone: silent', async (t) => {
  const { edit } = await setUp(t, { files: { 'a.jsx': component(`<h1>Old</h1>${badImage}`) } });
  assert.deepEqual(await edit('a.jsx', 'Old', 'New'), silent);
});

test('changing an element that already failed: silent', async (t) => {
  const { edit } = await setUp(t, { files: { 'a.jsx': component(badImage) } });
  assert.deepEqual(await edit('a.jsx', 'b.png', 'c.png'), silent);
});

test('new failure in warn mode: message shown, no permissionDecision in the output', async (t) => {
  const { edit } = await setUp(t, { files: { 'a.jsx': component('<h1>Old</h1>') } });
  const { code, output } = await edit('a.jsx', '<h1>Old</h1>', `<h1>Old</h1>${badImage}`);
  assert.equal(code, 0);
  assert.match(output.systemMessage, /image-alt/);
  assert.match(output.hookSpecificOutput.additionalContext, /image-alt/);
  assert.equal(output.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.doesNotMatch(JSON.stringify(output), /permissionDecision/);
});

test('new failure in block mode: permissionDecision is deny, reason names rule, line and fix', async (t) => {
  const { write } = await setUp(t, { settings: { gate: 'block' } });
  const { code, output } = await write('a.jsx', component(badImage));
  assert.equal(code, 0);
  assert.equal(output.hookSpecificOutput.permissionDecision, 'deny');
  const reason = output.hookSpecificOutput.permissionDecisionReason;
  assert.match(reason, /image-alt/);
  assert.match(reason, /line 3/);
  assert.match(reason, /alt=/);
});

test('a file with mixed line endings is checked', async (t) => {
  const mixed = component('<h1>Old</h1>').replace('\n', '\r\n');
  const { edit } = await setUp(t, { files: { 'a.jsx': mixed } });
  const { output } = await edit('a.jsx', '<main>\n    <h1>Old</h1>', `<main>\n    ${badImage}`);
  assert.match(output.systemMessage, /image-alt/);
});

test('an edit that cannot be matched to the file says it was not checked, and continues', async (t) => {
  const settings = { gate: 'block' };
  const { edit } = await setUp(t, { settings, files: { 'a.jsx': component('<h1>Old</h1>') } });
  const { code, output } = await edit('a.jsx', 'Missing', badImage);
  assert.equal(code, 0);
  assert.match(output.systemMessage, /a\.jsx was not checked/);
  assert.equal(output.hookSpecificOutput, undefined);
});

test('off mode, other file types and excepted paths: silent', async (t) => {
  const off = await setUp(t, { settings: { gate: 'off' } });
  assert.deepEqual(await off.write('a.jsx', component(badImage)), silent);

  const exceptions = [{ rule: 'image-alt', path: 'legacy*.jsx', reason: 'going away' }];
  const excepted = await setUp(t, { settings: { gate: 'block', exceptions } });
  assert.deepEqual(await excepted.write('notes.md', badImage), silent);
  assert.deepEqual(await excepted.write('legacy-a.jsx', component(badImage)), silent);
  assert.notEqual((await excepted.write('a.jsx', component(badImage))).output, null);
});

test('a file that cannot be parsed, before or after, is left alone', async (t) => {
  const { write } = await setUp(t, { files: { 'a.jsx': 'const = <' } });
  assert.deepEqual(await write('a.jsx', component(badImage)), silent);
  assert.deepEqual(await write('b.jsx', `${component(badImage)} <`), silent);
});

test('broken settings file: edit continues and the error is shown', async (t) => {
  const { write } = await setUp(t, { settings: '{ "gate": ' });
  const { code, output } = await write('a.jsx', component(badImage));
  assert.equal(code, 0);
  assert.match(output.systemMessage, /\.loupe\.json/);
  assert.equal(output.hookSpecificOutput, undefined);
});

test('internal crash: exit 0 and the error is shown', async (t) => {
  const { project } = await setUp(t);
  const { code, output } = await runHook('not json', project);
  assert.equal(code, 0);
  assert.match(output.systemMessage, /Loupe/);
  assert.equal(output.hookSpecificOutput, undefined);
});

test('packages not installed: exit 0 and the error is shown', async (t) => {
  const { project } = await setUp(t);
  for (const folder of ['hooks', 'scanner']) {
    await cp(join(root, folder), join(project, 'plugin', folder), { recursive: true });
  }
  await cp(join(root, 'package.json'), join(project, 'plugin', 'package.json'));
  const input = {
    tool_name: 'Write',
    tool_input: { file_path: join(project, 'a.jsx'), content: component(badImage) },
  };
  const { code, output } = await runHook(input, project, join(project, 'plugin', 'hooks', 'gate.js'));
  assert.equal(code, 0);
  assert.match(output.systemMessage, /Loupe/);
});

test('a 2,000-line file is checked in under a second', async (t) => {
  const { write } = await setUp(t);
  const lines = Array.from({ length: 2000 }, (_, index) => `<p>Line ${index}</p>`).join('\n');
  const started = performance.now();
  const { output } = await write('a.jsx', component(`${lines}${badImage}`));
  assert.ok(performance.now() - started < 1000);
  assert.match(output.systemMessage, /image-alt/);
});

test('the hook runs node on a full plugin path, for Edit and Write', async () => {
  const { hooks } = JSON.parse(await readFile(join(root, 'hooks', 'hooks.json'), 'utf8'));
  assert.deepEqual(hooks, {
    PreToolUse: [
      {
        matcher: 'Edit|Write',
        hooks: [
          {
            type: 'command',
            command: 'node',
            args: ['${CLAUDE_PLUGIN_ROOT}/hooks/gate.js'],
            timeout: 10,
          },
        ],
      },
    ],
  });
});
