import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';

const pagesDir = join(import.meta.dirname, '..', 'fixtures', 'pages');

// Serves tests/fixtures/pages, plus any routes passed in: { '/path': (request, response) => void }.
export async function startSite(routes = {}) {
  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost');
    if (routes[pathname]) {
      routes[pathname](request, response);
      return;
    }
    try {
      const html = await readFile(join(pagesDir, pathname));
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html);
    } catch {
      response.writeHead(404, { 'content-type': 'text/html' }).end('<h1>Not found</h1>');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
