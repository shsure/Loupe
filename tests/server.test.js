import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { startSite } from './helpers/site.js';

const root = join(import.meta.dirname, '..');
let site;
let project;
let client;

before(async () => {
  site = await startSite();
  project = await mkdtemp(join(tmpdir(), 'loupe-server-'));
  client = new Client({ name: 'loupe-tests', version: '0.0.0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [join(root, 'scanner', 'server.js')],
      env: { ...process.env, CLAUDE_PROJECT_DIR: project },
    }),
  );
});
after(async () => {
  await client.close();
  await site.close();
  await rm(project, { recursive: true });
});

const call = (args) => client.callTool({ name: 'scan_page', arguments: args });

test('server lists scan_page and returns findings over stdio', async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((tool) => tool.name), ['scan_page']);

  const response = await call({ url: `${site.origin}/bad.html`, widths: [390] });
  assert.ok(!response.isError);
  const result = JSON.parse(response.content[0].text);
  assert.ok(result.findings.some((finding) => finding.rule === 'image-alt'));
  assert.deepEqual(result.pages.map((page) => page.width), [390]);
});

test('capture adds an image and an outline, and keeps them out of the result', async () => {
  const url = `${site.origin}/bad.html`;
  const { content } = await call({ url, widths: [390, 1440], capture: true });
  assert.deepEqual(content.map((item) => item.type), ['text', 'text', 'image', 'text', 'image']);
  assert.deepEqual(JSON.parse(content[0].text).pages, [{ page: url, width: 390 }, { page: url, width: 1440 }]);
  assert.match(content[1].text, /390 px/);
  assert.match(content[1].text, /button "Pay"/);
  assert.equal(content[2].mimeType, 'image/jpeg');
  assert.match(content[3].text, /1440 px/);
});

test('widths come from the project settings when the call gives none', async (t) => {
  const settings = join(project, '.loupe.json');
  t.after(() => rm(settings));
  await writeFile(settings, JSON.stringify({ widths: [800] }));
  const response = await call({ url: `${site.origin}/good.html` });
  assert.deepEqual(JSON.parse(response.content[0].text).pages.map((page) => page.width), [800]);

  await writeFile(settings, '{');
  const broken = await call({ url: `${site.origin}/good.html` });
  assert.equal(broken.isError, true);
  assert.match(broken.content[0].text, /\.loupe\.json/);
});

test('bad arguments are reported as tool errors', async () => {
  assert.equal((await call({})).isError, true);
  assert.equal((await call({ url: `${site.origin}/good.html`, widths: ['wide'] })).isError, true);
});

test('plugin starts the server with node and a full plugin path', async () => {
  const manifest = await readFile(join(root, '.claude-plugin', 'plugin.json'), 'utf8');
  assert.deepEqual(JSON.parse(manifest).mcpServers, {
    loupe: { command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/scanner/server.js'] },
  });
});

test('the repository has no .mcp.json, which would fail for anyone who opens it as a project', async () => {
  await assert.rejects(access(join(root, '.mcp.json')), { code: 'ENOENT' });
});
