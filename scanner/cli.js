import { parseArgs } from 'node:util';
import { loadConfig } from './config.js';
import { toMarkdown } from './report.js';
import { scan } from './scan.js';

const exitCodes = { clean: 0, failures: 1, incomplete: 2 };

async function run() {
  const { values } = parseArgs({
    options: {
      url: { type: 'string', multiple: true },
      project: { type: 'string', default: process.cwd() },
    },
  });
  const config = await loadConfig(values.project);
  const urls = values.url ?? config.urls;
  if (urls.length === 0) {
    throw new Error('No address to scan. Pass --url, or list "urls" in .loupe.json.');
  }

  const result = await scan({ urls, widths: config.widths, exceptions: config.exceptions });
  process.stdout.write(toMarkdown(result));
  if (result.errors.length > 0) {
    return exitCodes.incomplete;
  }
  return result.findings.some(({ status }) => status === 'fail')
    ? exitCodes.failures
    : exitCodes.clean;
}

try {
  process.exitCode = await run();
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = exitCodes.incomplete;
}
